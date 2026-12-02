import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const teams = await prisma.personalTeam.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      members: {
        include: { person: { select: { id: true, name: true, email: true, portalEnabled: true } } },
      },
      _count: { select: { projects: true } },
    },
  });
  return NextResponse.json(teams);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.name || !String(body.name).trim()) {
    return NextResponse.json({ error: "Team name is required." }, { status: 400 });
  }
  const team = await prisma.personalTeam.create({ data: { name: String(body.name).trim() } });
  return NextResponse.json(team, { status: 201 });
}
