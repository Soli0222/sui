// Prisma 8 wraps the PostgreSQL driver error in its cause chain.
export function hasSqlState(error: unknown, code: string): boolean {
  while (error instanceof Error) {
    if ("code" in error && error.code === code) return true;
    error = error.cause;
  }
  return false;
}
