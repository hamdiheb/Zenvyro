// New labels get the next colour in this palette, so neighbouring labels look different.
export const LABEL_COLORS = ['#5B5BF6', '#06B6D4', '#16A34A', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#0EA5E9']

export function pickNextLabelColor(existingLabelCount) {
  return LABEL_COLORS[existingLabelCount % LABEL_COLORS.length]
}
