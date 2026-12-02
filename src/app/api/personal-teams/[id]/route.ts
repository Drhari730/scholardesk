import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (!body.name || !String(body.name).trim()) {
    return NextResponse.json({ error: "Team name is required." }, { status: 400 });
  }
  const team = await prisma.personalTeam.update({
    where: { id },
    data: { name: String(body.name).trim() },
  });
  return NextResponse.json(team);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Unlink projects (keep them), then delete the team (cascade removes memberships)
  await prisma.personalProject.updateMany({ where: { teamId: id }, data: { teamId: null } });
  await prisma.personalTeam.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
