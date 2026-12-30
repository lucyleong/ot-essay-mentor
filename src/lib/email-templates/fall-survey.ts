import { emailLayout } from './layout'

export function fallSurveyEmail(surveyUrl: string) {
  const subject = 'How was your experience this fall? (90 seconds)'

  const content = `
    <h1 style="margin:0 0 6px;font-size:20px;font-weight:500;color:#2C2C2A;">
      We enjoyed working with you this fall!
    </h1>

    <p style="margin:0 0 20px;font-size:14px;color:#5F5E5A;line-height:1.5;">
      Now we're hoping you'll spend 90 seconds telling us how it was for you. Fair, right? Here's the link.
    </p>

    <a href="${surveyUrl}" style="display:inline-block;background:#582C83;color:#EEEDFE;text-decoration:none;font-size:14px;font-weight:500;padding:10px 24px;border-radius:8px;">
      Give feedback →
    </a>
  `

  return { subject, html: emailLayout(content, subject) }
}
