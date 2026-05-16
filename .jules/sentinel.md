## 2026-05-16 - [CRITICAL] Remove hardcoded Tavily API key
**Vulnerability:** A hardcoded Tavily API key (`tvly-4E6Z3F19M7L8R5K0N2P4`) was found in `lib/live-search.ts` and `lib/search.ts`.
**Learning:** Hardcoded secrets in code are a major security risk as they can be exposed in version control. Falling back to a hardcoded string when an environment variable is missing is a common but dangerous pattern.
**Prevention:** Always use environment variables for secrets and implement explicit checks to ensure they are defined, failing loudly instead of falling back to a hardcoded secret. Use a `.env.example` file to document required environment variables.
