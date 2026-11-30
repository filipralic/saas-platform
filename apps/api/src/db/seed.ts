import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { loadConfig } from '../config.js';

/**
 * Demo data: two tenants, a user for every role, and one user who belongs to BOTH tenants
 * (to show tenant switching and isolation). Idempotent. Password for everyone: Password123!
 */
export const DEMO_PASSWORD = 'Password123!';

const client = new pg.Client({ connectionString: loadConfig().DATABASE_URL });
await client.connect();
const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

const user = async (email: string, name: string) =>
  (
    await client.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET name = excluded.name RETURNING id`,
      [email, name, hash],
    )
  ).rows[0]!.id;

const orgs = [
  {
    slug: 'acme',
    name: 'Acme Corp',
    plan: 'pro',
    members: [
      ['owner@acme.test', 'Olivia Owner', 'owner'],
      ['admin@acme.test', 'Adam Admin', 'admin'],
      ['member@acme.test', 'Mia Member', 'member'],
      ['viewer@acme.test', 'Victor Viewer', 'viewer'],
      ['sam@consultant.test', 'Sam Consultant', 'member'],
    ],
    projects: [
      [
        'Website redesign',
        'New marketing site and design system',
        [
          ['Audit current pages', 'done', 'medium'],
          ['Design new homepage', 'in_progress', 'high'],
          ['Set up component library', 'in_progress', 'high'],
          ['Migrate blog content', 'todo', 'low'],
          ['Accessibility review', 'todo', 'medium'],
        ],
      ],
      [
        'Mobile app v2',
        'Offline support and push notifications',
        [
          ['Offline sync spike', 'done', 'high'],
          ['Push notification service', 'todo', 'medium'],
          ['App store screenshots', 'todo', 'low'],
        ],
      ],
    ],
  },
  {
    slug: 'globex',
    name: 'Globex Inc',
    plan: 'free',
    members: [
      ['owner@globex.test', 'Gary Globex', 'owner'],
      ['sam@consultant.test', 'Sam Consultant', 'viewer'],
    ],
    projects: [
      [
        'Q3 planning',
        'Quarterly goals and OKRs',
        [
          ['Draft OKRs', 'in_progress', 'high'],
          ['Budget review', 'todo', 'medium'],
        ],
      ],
    ],
  },
] as const;

try {
  for (const org of orgs) {
    const existing = await client.query('SELECT 1 FROM organizations WHERE slug = $1', [org.slug]);
    if (existing.rowCount) continue;
    const orgId = randomUUID();
    await client.query('BEGIN');
    // Seed through the same RLS context the app uses.
    await client.query(`SELECT set_config('app.current_org', $1, true)`, [orgId]);
    await client.query('INSERT INTO organizations (id, slug, name, plan) VALUES ($1, $2, $3, $4)', [
      orgId,
      org.slug,
      org.name,
      org.plan,
    ]);
    const ids: string[] = [];
    for (const [email, name, role] of org.members) {
      const id = await user(email, name);
      ids.push(id);
      await client.query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [orgId, id, role]);
    }
    for (const [name, description, tasks] of org.projects) {
      const { rows } = await client.query<{ id: string }>(
        'INSERT INTO projects (org_id, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
        [orgId, name, description, ids[0]],
      );
      for (const [i, [title, status, priority]] of tasks.entries()) {
        await client.query(
          `INSERT INTO tasks (org_id, project_id, title, status, priority, assignee_id, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now() - make_interval(hours => $8))`,
          [
            orgId,
            rows[0]!.id,
            title,
            status,
            priority,
            ids[i % ids.length],
            ids[(i + 1) % ids.length],
            tasks.length - i,
          ],
        );
      }
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, target_type, target_id) VALUES ($1::uuid, $2, 'org.created', 'organization', $1::text)`,
      [orgId, ids[0]],
    );
    await client.query('COMMIT');
  }
  console.log(`Seeded. Sign in with any of these (password ${DEMO_PASSWORD}):`);
  console.log('  owner@acme.test, admin@acme.test, member@acme.test, viewer@acme.test,');
  console.log('  owner@globex.test, sam@consultant.test (member of Acme AND viewer of Globex)');
} finally {
  await client.end();
}
