import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { manuscriptProgress } from "@/lib/constants";
import { formatBudget, notifyTeam } from "@/lib/personal-teams";

export async function GET() {
  const projects = await prisma.personalProject.findMany({
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    include: {
      createdBy: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
    },
  });
  return NextResponse.json(projects);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.title || !String(body.title).trim()) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }
  const kind = body.kind === "MANUSCRIPT" ? "MANUSCRIPT" : "GENERAL";
  const stage = kind === "MANUSCRIPT" ? String(body.stage || "IDEA") : null;
  const progress =
    kind === "MANUSCRIPT"
      ? manuscriptProgress(stage)
      : Math.max(0, Math.min(100, Number(body.progress) || 0));

  const teamId = body.teamId || null;
  const currency = body.currency || "INR";
  const budget =
    body.budget !== undefined && body.budget !== "" && !isNaN(Number(body.budget))
      ? Number(body.budget)
      : null;

  const project = await prisma.personalProject.create({
    data: {
      title: String(body.title).trim(),
      description: body.description || null,
      category: body.category || null,
      status: body.status || "ACTIVE",
      priority: body.priority || "MEDIUM",
      kind,
      stage,
      journal: kind === "MANUSCRIPT" ? body.journal || null : null,
      progress,
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
      checklist: body.checklist ?? null,
      notes: body.notes || null,
      teamId,
      budget,
      currency,
    },
  });

  if (teamId) {
    await notifyTeam(teamId, project.title, project.description, formatBudget(budget, currency), "added");
  }

  return NextResponse.json(project, { status: 201 });
}
