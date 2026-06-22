import { Prisma, prisma } from "@repo/database";
import config from "../config/config";
import { ApiError } from "../utils/apiError";

type EmailMessage = {
  firmId?: string | null;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  template?: string;
  metadata?: Record<string, unknown>;
};

type ProviderResult = {
  providerMessageId?: string;
};

const providerName = () => config.EMAIL_PROVIDER.trim().toLowerCase();
const normalizeJson = (value: unknown) => value as Prisma.InputJsonValue;

const sendWithResend = async (message: EmailMessage): Promise<ProviderResult> => {
  if (!config.RESEND_API_KEY) {
    throw new ApiError(500, "RESEND_API_KEY is not configured", "EMAIL_NOT_CONFIGURED");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.EMAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html,
      reply_to: config.EMAIL_REPLY_TO,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    id?: string;
    message?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new ApiError(
      502,
      body.message || body.error || "Email provider rejected the message",
      "EMAIL_PROVIDER_ERROR",
    );
  }

  return { providerMessageId: body.id };
};

export const emailService = {
  async send(message: EmailMessage): Promise<ProviderResult> {
    const provider = providerName();
    const delivery = await prisma.emailDelivery.create({
      data: {
        firmId: message.firmId,
        to: message.to,
        subject: message.subject,
        template: message.template,
        provider,
        metadata:
          message.metadata === undefined ? undefined : normalizeJson(message.metadata),
      },
      select: { id: true },
    });

    try {
      let result: ProviderResult;

      if (provider === "resend") {
        result = await sendWithResend(message);
      } else if (provider === "console") {
        console.info("Email service console delivery:", {
          to: message.to,
          subject: message.subject,
        });
        result = {};
      } else {
        throw new ApiError(
          500,
          `Unsupported email provider: ${provider}`,
          "EMAIL_PROVIDER_UNSUPPORTED",
        );
      }

      await prisma.emailDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "SENT",
          providerMessageId: result.providerMessageId,
          sentAt: new Date(),
        },
      });

      return result;
    } catch (error) {
      await prisma.emailDelivery
        .update({
          where: { id: delivery.id },
          data: {
            status: "FAILED",
            error: error instanceof Error ? error.message : "Unknown error",
            failedAt: new Date(),
          },
        })
        .catch(() => undefined);

      throw error;
    }
  },
};
