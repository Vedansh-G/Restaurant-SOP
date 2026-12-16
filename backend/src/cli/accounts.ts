/**
 * Operator commands for account provisioning. They use DATABASE_URL and print a one-time setup
 * token to the terminal; only its hash is stored, so it cannot be shown again.
 *
 *   npm run accounts -- bootstrap --organization "Spice Route" --owner-name "Asha Rao" --owner-email asha@example.com
 *   npm run accounts -- setup-link --identifier asha@example.com
 */
import { parseArgs } from 'node:util';
import { ConfigurationError, loadEnvironment } from '../config/env.ts';
import { createDatabase } from '../database/client.ts';
import { BootstrapError, bootstrapOrganization } from '../modules/auth/auth.bootstrap.ts';
import { createPostgresAuthStore } from '../modules/auth/auth.repository.pg.ts';
import { normalizeLoginIdentifier } from '../modules/auth/auth.schemas.ts';
import { issueSetupToken } from '../modules/auth/auth.service.ts';
import { AppError } from '../shared/errors/app-error.ts';

const USAGE = `Usage:
  accounts bootstrap  --organization <name> --owner-name <name> --owner-email <email> [--setup-url <url>]
  accounts setup-link --identifier <email or employee id> [--setup-url <url>]`;

function printToken(token: string, expiresAt: Date, setupUrl: string | undefined): void {
  if (setupUrl) {
    // In the fragment, which browsers do not send to servers or put in Referer headers.
    const url = new URL(setupUrl);
    url.hash = `token=${token}`;
    console.log(`Setup link:  ${url.href}`);
  } else {
    console.log(`Setup token: ${token}`);
  }
  console.log(`Expires:     ${expiresAt.toISOString()}`);
  console.log('Single use, shown once. Share it privately with the account holder.');
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      organization: { type: 'string' },
      'owner-name': { type: 'string' },
      'owner-email': { type: 'string' },
      identifier: { type: 'string' },
      'setup-url': { type: 'string' },
    },
  });
  const command = positionals.length === 1 ? positionals[0] : undefined;
  if (command !== 'bootstrap' && command !== 'setup-link') {
    console.error(USAGE);
    return 2;
  }
  const setupUrl = values['setup-url'];
  if (setupUrl !== undefined && !URL.canParse(setupUrl)) {
    console.error('--setup-url must be an absolute URL.');
    return 2;
  }

  const config = loadEnvironment();
  const { pool } = createDatabase(config.DATABASE_URL, 2);
  try {
    if (command === 'bootstrap') {
      const result = await bootstrapOrganization(pool, {
        organizationName: values.organization ?? '',
        ownerName: values['owner-name'] ?? '',
        ownerEmail: values['owner-email'] ?? '',
      });
      console.log(`Organization: ${result.organizationId}`);
      console.log(`Owner:        ${result.ownerId}`);
      printToken(result.setupToken, result.expiresAt, setupUrl);
      return 0;
    }

    const store = createPostgresAuthStore(pool);
    const record = values.identifier ? await store.findLogin(normalizeLoginIdentifier(values.identifier)) : null;
    if (!record) {
      console.error('No account has that identifier.');
      return 1;
    }
    const issued = await issueSetupToken(store, record.userId, null);
    printToken(issued.token, issued.expiresAt, setupUrl);
    return 0;
  } finally {
    await pool.end();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  // Only messages written for operators are printed; driver errors can contain connection details.
  if (error instanceof BootstrapError || error instanceof ConfigurationError || error instanceof AppError) {
    console.error(error.message);
  } else {
    const code = (error as { code?: unknown }).code;
    console.error(`The command failed${typeof code === 'string' ? ` (${code})` : ''}. Check the database connection and that migrations are applied.`);
  }
  process.exitCode = 1;
}
