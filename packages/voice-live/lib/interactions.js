/** Pure descriptors for pending DSH questions/approvals. They never decide an approval or fabricate an answer. */

function localized(value, locale = 'ru') {
  if (typeof value === 'string') return value.trim();
  if (value !== null && typeof value === 'object') return String(value[locale] ?? value.ru ?? value.en ?? Object.values(value).find(entry => typeof entry === 'string') ?? '').trim();
  return '';
}

/**
 * Only one ordinary structured question can be answered by voice. Approval, plan-review and multi-question batches
 * stay on DSH's own UI; this function never converts an approval into an answerable question.
 * @param {unknown} request
 */
export function questionVoiceSpec(request) {
  const questions = Array.isArray(request?.questions) ? request.questions : [];
  if (questions.length !== 1) return null;
  const item = questions[0];
  if (typeof item?.id !== 'string' || item.id.length === 0 || typeof item.question !== 'string' || item.question.trim().length === 0) return null;
  if (item.intent?.kind === 'approval' || item.intent?.kind === 'plan-review') return null;
  const labels = Array.isArray(item.options) ? item.options.map(option => typeof option?.label === 'string' ? option.label.trim() : '').filter(Boolean) : [];
  return { id: item.id, labels, multiSelect: item.multiSelect === true };
}

/** @param {unknown} request AskUserQuestionRequestEvent-shaped value from DSH */
export function describeQuestion(request) {
  const questions = Array.isArray(request?.questions) ? request.questions : [];
  const voiceable = questionVoiceSpec(request) !== null;
  const parts = [];
  let manual = false;
  for (const item of questions) {
    if (item?.intent?.kind === 'approval' || item?.intent?.kind === 'plan-review') manual = true;
    const question = typeof item?.question === 'string' ? item.question.trim() : '';
    if (!question) continue;
    const options = Array.isArray(item.options) ? item.options.map(option => typeof option?.label === 'string' ? option.label.trim() : '').filter(Boolean) : [];
    parts.push(options.length > 0 ? `${question} Варианты: ${options.join(', ')}.` : `${question}.`);
  }
  if (parts.length === 0) return null;
  const fallback = manual ? 'Голосом подтверждать нельзя.' : voiceable ? 'Можно ответить голосом: нажмите «Говорить». Или ответьте текстом.' : 'Нужен текстовый ввод.';
  const text = `${manual ? 'Требуется подтверждение в интерфейсе DSH.' : 'Вопрос пользователю.'} ${parts.join(' ')} ${fallback}`;
  return { kind: manual ? 'manual-confirmation' : 'question', text, canVoice: voiceable };
}

/** @param {unknown} request ApprovalRequestEvent-shaped value from DSH */
export function describeApproval(request) {
  const reason = localized(request?.displayReason) || (typeof request?.reason === 'string' ? request.reason.trim() : '');
  const tool = typeof request?.toolName === 'string' ? request.toolName.trim() : '';
  const summary = reason || tool || 'действие агента';
  return {
    kind: 'manual-confirmation',
    text: `Требуется подтверждение: ${summary}. Подтвердите или отклоните его в интерфейсе DSH. Голосом подтверждать нельзя.`,
    canVoice: false,
  };
}
