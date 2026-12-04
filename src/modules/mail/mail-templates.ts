/**
 * Admin-editable mail templates: the defaults below are used until an admin
 * saves their own version (MailTemplate table, same id).
 * Placeholders replaced at send time: {fullName}, {email}, {loginUrl}.
 */
export const REGISTRATION_APPROVED_TEMPLATE_ID = 'registration-approved';

export const MAIL_TEMPLATE_DEFAULTS: Record<
  string,
  { subject: string; body: string }
> = {
  [REGISTRATION_APPROVED_TEMPLATE_ID]: {
    subject: 'Тіркелу расталды / Регистрация подтверждена — Researchers.kz',
    body: [
      '{fullName}, сәлеметсіз бе!',
      '',
      'Сіздің Researchers.kz платформасына тіркелу өтінішіңізді әкімші растады. Енді аккаунтыңызға кіре аласыз:',
      '{loginUrl}',
      '',
      'Здравствуйте, {fullName}!',
      'Администратор подтвердил вашу заявку на регистрацию на платформе Researchers.kz. Теперь вы можете войти в аккаунт:',
      '{loginUrl}',
      '',
      'Researchers.kz — Қазақстан ғалымдарының платформасы',
    ].join('\n'),
  },
};

/** Fills {fullName}, {email}, {loginUrl} in a template string. */
export function renderMailTemplate(
  template: string,
  vars: { fullName: string; email: string; loginUrl: string },
): string {
  return template
    .replaceAll('{fullName}', vars.fullName)
    .replaceAll('{email}', vars.email)
    .replaceAll('{loginUrl}', vars.loginUrl);
}
