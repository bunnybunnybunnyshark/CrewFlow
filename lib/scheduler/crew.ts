import type { SchedulerInput, SchedulerTask, Technician } from "./types";

type SkillSlot = { skill: string | null };

function getSlots(task: SchedulerTask, input: SchedulerInput): SkillSlot[] {
  const requirements = input.requirements.filter((requirement) => requirement.taskId === task.id);
  const effectiveRequirements = requirements.length > 0 ? requirements : [{ skill: undefined, headcount: 1 }];
  return effectiveRequirements.flatMap((requirement) =>
    Array.from({ length: requirement.headcount }, () => ({ skill: requirement.skill?.trim().toLocaleLowerCase() ?? null })),
  );
}

function hasSkill(technician: Technician, skill: string | null): boolean {
  if (skill === null) return true;
  return technician.skills.some((candidate) => candidate.trim().toLocaleLowerCase() === skill);
}

export function hasSufficientSkills(task: SchedulerTask, input: SchedulerInput): boolean {
  const slots = getSlots(task, input);
  const activeTechnicians = input.technicians.filter((technician) => technician.active);
  return matchSlots(slots, activeTechnicians) !== null;
}

export function matchAvailableCrew(
  task: SchedulerTask,
  input: SchedulerInput,
  availableTechnicians: Technician[],
): string[] | null {
  return matchSlots(getSlots(task, input), availableTechnicians);
}

function matchSlots(slots: SkillSlot[], technicians: Technician[]): string[] | null {
  const orderedSlots = slots
    .map((slot, index) => ({ slot, index, eligibleCount: technicians.filter((technician) => hasSkill(technician, slot.skill)).length }))
    .sort((left, right) => left.eligibleCount - right.eligibleCount || left.index - right.index);
  if (orderedSlots.some((item) => item.eligibleCount === 0)) return null;

  const technicianToSlot = new Map<string, number>();
  const slotToTechnician = new Map<number, string>();
  const assignSlot = (slotIndex: number, visited: Set<string>): boolean => {
    const slot = slots[slotIndex];
    if (!slot) return false;
    for (const technician of technicians) {
      if (!hasSkill(technician, slot.skill) || visited.has(technician.id)) continue;
      visited.add(technician.id);
      const previouslyAssignedSlot = technicianToSlot.get(technician.id);
      if (previouslyAssignedSlot === undefined || assignSlot(previouslyAssignedSlot, visited)) {
        technicianToSlot.set(technician.id, slotIndex);
        slotToTechnician.set(slotIndex, technician.id);
        return true;
      }
    }
    return false;
  };

  for (const { index } of orderedSlots) {
    if (!assignSlot(index, new Set<string>())) return null;
  }
  return [...slotToTechnician.values()];
}
