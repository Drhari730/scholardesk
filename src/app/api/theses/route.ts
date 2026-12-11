import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createPortalMagicToken } from "@/lib/auth";
import { sendEmail, thesisInviteEmail, getEmailBranding, isEmailConfigured } from "@/lib/email";
import { seedMilestones, DEFAULT_SYNOPSIS_DAYS } from "@/lib/thesis-timeline";

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://scholardesk-production-55cf.up.railway.app";

const PLACEHOLDER_TITLE = "Thesis title to be added by the student";

function addMonths(d: Date, m: number) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + m);
  return x;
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

  const personId = body.personId ? String(body.personId) : null;
  const person = personId ? await prisma.person.findUnique({ where: { id: personId } }) : null;

  const studentName = person ? person.name : body.studentName ? String(body.studentName).trim() : "";
  if (!studentName) {
    return NextResponse.json({ error: "Choose a student, or type a student name." }, { status: 400 });
  }
  // A linked student can fill in the title themselves; an unlinked thesis needs one now.
  const typedTitle = body.title ? String(body.title).trim() : "";
  if (!typedTitle && !person) {
    return NextResponse.json({ error: "Add a thesis title, or link a portal student who will add it." }, { status: 400 });
  }

  const degree = body.degree === "PHD" ? "PHD" : "MASTERS";
  const start = body.startDate ? new Date(body.startDate) : new Date();
  const end = body.expectedEndDate
    ? new Date(body.expectedEndDate)
    : addMonths(start, degree === "PHD" ? 48 : 24);
  const synopsisDue = body.synopsisDueDate
    ? new Date(body.synopsisDueDate)
    : new Date(start.getTime() + DEFAULT_SYNOPSIS_DAYS * 864e5);

  const milestones = body.milestones ?? JSON.stringify(seedMilestones(degree, start, end, synopsisDue));

  const thesis = await prisma.thesis.create({
    data: {
      title: typedTitle || PLACEHOLDER_TITLE,
      studentName,
      personId: person?.id ?? null,
      degree,
      status: body.status || "ONGOING",
      supervisor: body.supervisor || null,
      startDate: start,
      expectedEndDate: end,
      synopsisDueDate: synopsisDue,
      milestones,
      notes: body.notes || null,
    },
  });

  // Email the student so they can fill in their own details.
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
      degreeLabel: degree === "PHD" ? "PhD" : "Masters",
      loginUrl,
      hasPortalAccess: person.portalEnabled,
      synopsisDueDate: synopsisDue.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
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

  return NextResponse.json({ ...thesis, emailSent, emailNote }, { status: 201 });
}
