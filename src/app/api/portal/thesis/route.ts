import { NextRequest, NextResponse } from "next/server";
import { getPortalSessionFromRequest, getOwnerEmail } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendEmail, thesisUpdateEmail, getEmailBranding, isEmailConfigured } from "@/lib/email";

// A portal student updates their own thesis timeline (milestones) and/or status.
export async function PATCH(req: NextRequest) {
  const session = await getPortalSessionFromRequest(req);
  if (!session || session.role !== "portal") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const person = await prisma.person.findUnique({ where: { id: session.personId } });
  if (!person) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));

  // Resolve the student's thesis (by id if given, else their most recent one)
  const thesis = body.thesisId
    ? await prisma.thesis.findUnique({ where: { id: String(body.thesisId) } })
    : await prisma.thesis.findFirst({ where: { personId: person.id }, orderBy: { createdAt: "desc" } });

  if (!thesis || thesis.personId !== person.id) {
    return NextResponse.json({ error: "No thesis linked to you" }, { status: 404 });
  }

  const data: {
    milestones?: string | null;
    status?: string;
    title?: string;
    startDate?: Date | null;
    expectedEndDate?: Date | null;
    studentUpdate?: string | null;
    studentUpdatedAt?: Date;
  } = {};
  if (body.milestones !== undefined) data.milestones = body.milestones ?? null;
  if (body.status !== undefined) data.status = String(body.status);
  if (body.title !== undefined && String(body.title).trim()) data.title = String(body.title).trim().slice(0, 500);
  if (body.startDate !== undefined) data.startDate = body.startDate ? new Date(body.startDate) : null;
  if (body.expectedEndDate !== undefined) data.expectedEndDate = body.expectedEndDate ? new Date(body.expectedEndDate) : null;
  if (body.studentUpdate !== undefined) {
    data.studentUpdate = String(body.studentUpdate).trim().slice(0, 3000) || null;
    data.studentUpdatedAt = new Date();
  }

  const updated = await prisma.thesis.update({ where: { id: thesis.id }, data });

  // Notify the supervisor, saying what changed
  const ownerEmail = await getOwnerEmail();
  if (ownerEmail && isEmailConfigured()) {
    const branding = await getEmailBranding();
    const changes: string[] = [];
    if (data.title !== undefined && data.title !== thesis.title) changes.push("the thesis title");
    if (data.startDate !== undefined || data.expectedEndDate !== undefined) changes.push("the start/end dates");
    if (data.status !== undefined && data.status !== thesis.status) changes.push("the status");
    if (data.milestones !== undefined && data.milestones !== thesis.milestones) changes.push("the milestone timeline");
    if (data.studentUpdate !== undefined) changes.push("their progress note");
    const what = changes.length ? changes.join(", ") : "their thesis details";
    const note = data.studentUpdate ? ` Their note: "${data.studentUpdate}"` : "";
    const template = thesisUpdateEmail({
      recipientName: branding.name,
      actorName: person.name,
      thesisTitle: updated.title,
      studentName: updated.studentName,
      summary: `${person.name} updated ${what} from the Team Portal.${note}`,
    });
    await sendEmail({ to: ownerEmail, ...template, category: "team" });
  }

  return NextResponse.json({ ok: true, thesis: updated });
}
