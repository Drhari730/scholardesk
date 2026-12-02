import { prisma } from "@/lib/prisma";
import { sendEmail, teamProjectEmail, getEmailBranding, isEmailConfigured } from "@/lib/email";

export function formatBudget(budget: number | null | undefined, currency: string | null | undefined) {
  if (budget === null || budget === undefined) return null;
  const sym = (currency ?? "INR") === "INR" ? "₹" : `${currency} `;
  return `${sym}${budget.toLocaleString("en-IN")}`;
}

export async function notifyTeam(
  teamId: string,
  projectTitle: string,
  description: string | null,
  budgetLabel: string | null,
  action: "added" | "updated"
) {
  if (!isEmailConfigured()) return;
  const team = await prisma.personalTeam.findUnique({
    where: { id: teamId },
    include: { members: { include: { person: { select: { name: true, email: true } } } } },
  });
  if (!team) return;
  const branding = await getEmailBranding();
  for (const m of team.members) {
    if (!m.person.email) continue;
    const template = teamProjectEmail({
      memberName: m.person.name,
      teamName: team.name,
      projectTitle,
      description,
      budget: budgetLabel,
      action,
      supervisorName: branding.name,
    });
    await sendEmail({ to: m.person.email, ...template, category: "team" });
  }
}
