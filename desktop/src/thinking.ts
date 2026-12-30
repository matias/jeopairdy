const common = ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'];
export function thinkingLevels(model: string) {
  switch (model.trim()) {
    case 'gemini-helium':
      return ['MINIMAL', ...common];
    case 'gemini-4-neon':
    case 'gemini-4-hydrogen':
      return common;
    default:
      return [];
  }
}
export function thinkingLevel(model: string, requested?: string) {
  const levels = thinkingLevels(model);
  if (!levels.length) return undefined;
  if (requested && !levels.includes(requested))
    throw Error('Check the thinking level for ' + model + ' in Settings.');
  return requested || 'LOW';
}
export type ThinkingSettings = {
  generationThinking?: string;
  reviewThinking?: string;
};
