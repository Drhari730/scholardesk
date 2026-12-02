import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createPortalMagicToken } from "@/lib/auth";
import { sendEmail, personalProjectAccessEmail, isEmailConfigured } from "@/lib/email";

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://scholardesk-production-55cf.up.railway.app";

// Add a member to a team (grants personal-project access + emails them)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: teamId } = await params;
  const body = await req.json().catch(() => ({}));
  if (!body.personId) {
    return NextResponse.json({ error: "personId required" }, { status: 400 });
  }
  const personId = String(body.personId);

  const team = await prisma.personalTeam.findUnique({ where: { id: teamId } });
  if (!team) return NextResponse.json({ error: "Team not found" }, { status: 404 });

  const person = await prisma.person.findUnique({ where: { id: personId } });
  if (!person) return NextResponse.json({ error: "Person not found" }, { status: 404 });

  const existing = await prisma.personalTeamMember.findUnique({
    where: { teamId_personId: { teamId, personId } },
  });

  if (!existing) {
    await prisma.personalTeamMember.create({ data: { teamId, personId } });
    // Being on a team grants personal-project portal access
    if (!person.personalProjectMember) {
      await prisma.person.update({ where: { id: personId }, data: { personalProjectMember: true } });
    }
  }

  let emailSent = false;
  if (!existing && person.email && isEmailConfigured()) {
    let loginUrl = `${APP_URL}/portal/login`;
    if (person.portalEnabled) {
      const token = await createPortalMagicToken(person.id, person.name);
      loginUrl = `${APP_URL}/api/auth/portal/magic?token=${encodeURIComponent(token)}`;
    }
    const template = personalProjectAccessEmail({
      name: person.name,
      loginUrl,
      hasPortalAccess: person.portalEnabled,
    });
    const result = await sendEmail({ to: person.email, ...template, category: "team" });
    emailSent = result.success;
  }

  return NextResponse.json({ ok: true, emailSent, alreadyMember: !!existing });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: teamId } = await params;
  const personId = req.nextUrl.searchParams.get("personId");
  if (!personId) {
    return NextResponse.json({ error: "personId required" }, { status: 400 });
  }
  await prisma.personalTeamMember
    .delete({ where: { teamId_personId: { teamId, personId } } })
    .catch(() => {});
  return NextResponse.json({ ok: true });
}
