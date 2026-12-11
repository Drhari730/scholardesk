import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createPortalMagicToken } from "@/lib/auth";
import { sendEmail, thesisInviteEmail, getEmailBranding, isEmailConfigured } from "@/lib/email";
import { seedMilestones, DEFAULT_SYNOPSIS_DAYS } from "@/lib/thesis-timeline";

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://scholardesk-production-55cf.up.railway.app";

const PLACEHOLDER_TITLE = "Thesis title to be added by the student";
const MAX_BULK = 60;

function addMonths(d: Date, m: number) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + m);
  return x;
}

type PersonRow = { id: string; name: string; email: string | null; portalEnabled: boolean };

interface Plan {
  degree: "PHD" | "MASTERS";
  start: Date;
  end: Date;
  synopsisDue: Date;
  status: string;
  supervisor: string | null;
  notes: string | null;
  milestones?: string;
}

/** Create one thesis and (for a linked student) email them. */
async function createOne(plan: Plan, person: PersonRow | null, typedName: string, typedTitle: string) {
  const thesis = await prisma.thesis.create({
    data: {
      title: typedTitle || PLACEHOLDER_TITLE,
      studentName: person ? person.name : typedName,
      personId: person?.id ?? null,
      degree: plan.degree,
      status: plan.status,
      supervisor: plan.supervisor,
      startDate: plan.start,
      expectedEndDate: plan.end,
      synopsisDueDate: plan.synopsisDue,
      milestones: plan.milestones ?? JSON.stringify(seedMilestones(plan.degree, plan.start, plan.end, plan.synopsisDue)),
      notes: plan.notes,
    },
  });

  let emailSent = false;
  let emailNote = "";
  if (!person) {
    emailNote = "Not linked to a portal student, so no email was sent.";
  } else if (!person.email) {
    emailNote = `${person.name} has no email address on file, so no email was sent.`;
  } else if (!isEmailConfigured()) {
    emailNote = "Email is not configured on the server, so no email was sent.";
  } else {
    let loginUrl = `${APP_URL}/portal/login`;
    if (person.portalEnabled) {
      const token = await createPortalMagicToken(person.id, person.name);
      loginUrl = `${APP_URL}/api/auth/portal/magic?token=${encodeURIComponent(token)}`;
    }
    const branding = await getEmailBranding();
    const template = thesisInviteEmail({
      name: person.name,
      degreeLabel: plan.degree === "PHD" ? "PhD" : "Masters",
      loginUrl,
      hasPortalAccess: person.portalEnabled,
      synopsisDueDate: plan.synopsisDue.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      supervisorName: branding.name,
    });
    const result = await sendEmail({ to: person.email, ...template, category: "team" });
    emailSent = result.success;
    emailNote = result.success
      ? `Email sent to ${person.email}.`
      : "The email could not be sent. Check the email settings.";
    if (result.success && !person.portalEnabled) {
      emailNote += " They don't have portal access yet. Enable it in People so they can sign in.";
    }
  }
  return { thesis, emailSent, emailNote };
}

export async function GET() {
  const theses = await prisma.thesis.findMany({
    orderBy: [{ degree: "asc" }, { createdAt: "desc" }],
    include: { person: { select: { id: true, name: true, portalEnabled: true } } },
  });
  return NextResponse.json(theses);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  const degree: "PHD" | "MASTERS" = body.degree === "PHD" ? "PHD" : "MASTERS";
  const start = body.startDate ? new Date(body.startDate) : new Date();
  const end = body.expectedEndDate ? new Date(body.expectedEndDate) : addMonths(start, degree === "PHD" ? 48 : 24);
  const synopsisDue = body.synopsisDueDate
    ? new Date(body.synopsisDueDate)
    : new Date(start.getTime() + DEFAULT_SYNOPSIS_DAYS * 864e5);
  const plan: Plan = {
    degree,
    start,
    end,
    synopsisDue,
    status: body.status || "ONGOING",
    supervisor: body.supervisor || null,
    notes: body.notes || null,
    milestones: body.milestones ?? undefined,
  };

  // ---- Several students at once ----
  if (Array.isArray(body.personIds)) {
    const ids = Array.from(new Set(body.personIds.map((x: unknown) => String(x)).filter(Boolean))) as string[];
    if (ids.length === 0) {
      return NextResponse.json({ error: "Choose at least one student." }, { status: 400 });
    }
    if (ids.length > MAX_BULK) {
      return NextResponse.json({ error: `Please add at most ${MAX_BULK} students at a time.` }, { status: 400 });
    }

    const created: { id: string; studentName: string; emailSent: boolean; emailNote: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const id of ids) {
      const person = (await prisma.person.findUnique({ where: { id } })) as PersonRow | null;
      if (!person) {
        skipped.push({ name: id, reason: "person not found" });
        continue;
      }
      const existing = await prisma.thesis.findFirst({ where: { personId: id, degree } });
      if (existing) {
        skipped.push({ name: person.name, reason: `already has a ${degree === "PHD" ? "PhD" : "Masters"} thesis` });
        continue;
      }
      const r = await createOne(plan, person, "", "");
      created.push({ id: r.thesis.id, studentName: person.name, emailSent: r.emailSent, emailNote: r.emailNote });
    }

    const emailed = created.filter((c) => c.emailSent).length;
    const parts = [`Added ${created.length} student${created.length === 1 ? "" : "s"}; ${emailed} emailed.`];
    const notEmailed = created.filter((c) => !c.emailSent);
    if (notEmailed.length) parts.push(`Not emailed: ${notEmailed.map((c) => `${c.studentName} (${c.emailNote.replace(/\.$/, "")})`).join("; ")}.`);
    if (skipped.length) parts.push(`Skipped: ${skipped.map((s) => `${s.name} (${s.reason})`).join("; ")}.`);
    return NextResponse.json({ created, skipped, summary: parts.join(" ") }, { status: created.length ? 201 : 200 });
  }

  // ---- One student (linked or typed) ----
  const personId = body.personId ? String(body.personId) : null;
  const person = personId ? ((await prisma.person.findUnique({ where: { id: personId } })) as PersonRow | null) : null;
  const typedName = body.studentName ? String(body.studentName).trim() : "";
  if (!person && !typedName) {
    return NextResponse.json({ error: "Choose a student, or type a student name." }, { status: 400 });
  }
  const typedTitle = body.title ? String(body.title).trim() : "";
  if (!typedTitle && !person) {
    return NextResponse.json({ error: "Add a thesis title, or link a portal student who will add it." }, { status: 400 });
  }
  const r = await createOne(plan, person, typedName, typedTitle);
  return NextResponse.json({ ...r.thesis, emailSent: r.emailSent, emailNote: r.emailNote, summary: r.emailNote }, { status: 201 });
}
