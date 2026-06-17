import dotenv from "dotenv";
dotenv.config();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

if (process.env.NODE_ENV === "production") {
  if (!process.env.JWT_ACCESS_SECRET) {
    throw new Error("JWT_ACCESS_SECRET is not set");
  }
}

const config = {
  PORT: Number(process.env.PORT) || 3001,
  NODE_ENV: process.env.NODE_ENV || "development",
  DATABASE_URL: process.env.DATABASE_URL,
  REDIS_URL: process.env.REDIS_URL,
  JWT_ACCESS_SECRET:
    process.env.JWT_ACCESS_SECRET || "dev-only-access-secret-change-me",
  ACCESS_TOKEN_TTL_SECONDS: Number(process.env.ACCESS_TOKEN_TTL_SECONDS) || 60 * 15,
  REFRESH_TOKEN_TTL_SECONDS:
    Number(process.env.REFRESH_TOKEN_TTL_SECONDS) || 60 * 60 * 24 * 30,
  EMAIL_TOKEN_TTL_SECONDS: Number(process.env.EMAIL_TOKEN_TTL_SECONDS) || 60 * 30,
  RESET_TOKEN_TTL_SECONDS: Number(process.env.RESET_TOKEN_TTL_SECONDS) || 60 * 15,
  BCRYPT_SALT_ROUNDS: Number(process.env.BCRYPT_SALT_ROUNDS) || 12,
};

export default config;
