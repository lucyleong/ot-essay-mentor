import { emailLayout } from './layout'

export function collegeOutcomesEmail(outcomesUrl: string) {
  const subject = 'Heard back from any schools? Let us know!'

  const content = `
    <h1 style="margin:0 0 6px;font-size:20px;font-weight:500;color:#2C2C2A;">
      We're rooting for you!
    </h1>

    <p style="margin:0 0 20px;font-size:14px;color:#5F5E5A;line-height:1.5;">
      We'd love to hear how your college applications worked out. Please use this link to tell us which schools you've heard from and whether you were accepted, rejected, or waitlisted.
    </p>

    <a href="${outcomesUrl}" style="display:inline-block;background:#582C83;color:#EEEDFE;text-decoration:none;font-size:14px;font-weight:500;padding:10px 24px;border-radius:8px;">
      Report your admissions decisions →
    </a>
  `

  return { subject, html: emailLayout(content, subject) }
}
