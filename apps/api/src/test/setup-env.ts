process.env.NODE_ENV = "development";
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://test:test@localhost:5432/invento_test";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ?? "test-access-secret";
process.env.ACCESS_TOKEN_TTL_SECONDS =
  process.env.ACCESS_TOKEN_TTL_SECONDS ?? "900";
process.env.REFRESH_TOKEN_TTL_SECONDS =
  process.env.REFRESH_TOKEN_TTL_SECONDS ?? "2592000";
process.env.EMAIL_TOKEN_TTL_SECONDS =
  process.env.EMAIL_TOKEN_TTL_SECONDS ?? "1800";
process.env.RESET_TOKEN_TTL_SECONDS =
  process.env.RESET_TOKEN_TTL_SECONDS ?? "900";
process.env.BCRYPT_SALT_ROUNDS = process.env.BCRYPT_SALT_ROUNDS ?? "4";
