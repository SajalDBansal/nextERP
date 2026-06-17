type EmailMessage = {
  to: string;
  subject: string;
  text?: string;
  html?: string;
};

export const emailService = {
  async send(message: EmailMessage): Promise<void> {
    // Provider integration point:
    // Replace this body with Resend, SES, SendGrid, Postmark, etc.
    // The auth controllers already call higher-level helpers, so adding a real
    // provider should only require changing this service.
    console.info("Email service placeholder:", {
      to: message.to,
      subject: message.subject,
    });
  },
};
