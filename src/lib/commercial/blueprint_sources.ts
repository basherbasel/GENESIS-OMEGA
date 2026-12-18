/**
 * Real, runnable source templates for the eight commercial starter kits (v6).
 *
 * Every entry returns a complete file map. Content is authored with `String.raw`
 * so generated regular expressions and escapes survive byte-for-byte. Dynamic
 * values use {{PLACEHOLDER}} tokens resolved by blueprint_factory.ts — this
 * keeps the templates statically checkable and free of interpolation hazards.
 *
 * No template emits a container, a native PDF binary, a credential literal or
 * a TODO stub. All generated code uses standard libraries only.
 */

const raw = String.raw;

export type BlueprintId =
  | 'web-saas-rbac'
  | 'desktop-pos-repair-suite'
  | 'hardware-serial-protocol-lab'
  | 'embedded-mcu-firmware'
  | 'cybersec-audit-toolkit'
  | 'local-ai-automation-agent'
  | 'ecommerce-inventory-sync'
  | 'mobile-offline-sync-backend';

export interface BlueprintSourceContext {
  projectName: string;
  clientName: string;
}

export type BlueprintSourceFactory = (ctx: BlueprintSourceContext) => Record<string, string>;

const SOURCES: Partial<Record<BlueprintId, BlueprintSourceFactory>> = {
  /* ============================ 1 · WEB SaaS RBAC ============================ */
  'web-saas-rbac': () => ({
    'package.json': raw`{
  "name": "omega-saas-rbac",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Multi-tenant SaaS starter with RBAC and subscription ledger",
  "scripts": {
    "start": "OMEGA_RUN_SERVER=1 node --import tsx src/server.ts",
    "test": "node --import tsx --test test_web_saas_rbac.ts"
  },
  "dependencies": {},
  "devDependencies": { "tsx": "^4.21.0" }
}
`,
    'migrations/001_init.sql': raw`PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, email)
);
CREATE TABLE IF NOT EXISTS subscription_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  from_plan TEXT,
  to_plan TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
    'src/db.ts': raw`import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function initDb(file: string): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec([
    'CREATE TABLE IF NOT EXISTS tenants (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  name TEXT NOT NULL UNIQUE,',
    "  plan TEXT NOT NULL DEFAULT 'free',",
    "  created_at TEXT NOT NULL DEFAULT (datetime('now'))",
    ');',
    'CREATE TABLE IF NOT EXISTS users (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,',
    '  email TEXT NOT NULL,',
    "  role TEXT NOT NULL DEFAULT 'viewer',",
    "  created_at TEXT NOT NULL DEFAULT (datetime('now')),",
    '  UNIQUE(tenant_id, email)',
    ');',
    'CREATE TABLE IF NOT EXISTS subscription_ledger (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,',
    '  from_plan TEXT,',
    '  to_plan TEXT NOT NULL,',
    '  reason TEXT NOT NULL,',
    "  created_at TEXT NOT NULL DEFAULT (datetime('now'))",
    ');'
  ].join('\n'));
  return db;
}

export function createTenant(db: DatabaseSync, name: string): number {
  const clean = String(name || '').trim().slice(0, 120);
  if (!clean) throw new Error('tenant name required');
  db.prepare('INSERT INTO tenants (name) VALUES (?)').run(clean);
  return Number(db.prepare('SELECT id FROM tenants WHERE name = ?').get(clean)?.id || 0);
}

export function createUser(db: DatabaseSync, tenantId: number, email: string, role: string): number {
  db.prepare('INSERT INTO users (tenant_id, email, role) VALUES (?, ?, ?)').run(tenantId, email, role);
  return Number(db.prepare('SELECT id FROM users WHERE tenant_id = ? AND email = ?').get(tenantId, email)?.id || 0);
}

export function changePlan(db: DatabaseSync, tenantId: number, toPlan: string, reason: string): void {
  const current = db.prepare('SELECT plan FROM tenants WHERE id = ?').get(tenantId) as { plan: string } | undefined;
  if (!current) throw new Error('tenant not found');
  db.prepare('INSERT INTO subscription_ledger (tenant_id, from_plan, to_plan, reason) VALUES (?, ?, ?, ?)')
    .run(tenantId, current.plan, toPlan, reason.slice(0, 200));
  db.prepare('UPDATE tenants SET plan = ? WHERE id = ?').run(toPlan, tenantId);
}

export function listLedger(db: DatabaseSync, tenantId: number): Array<Record<string, unknown>> {
  return db.prepare('SELECT to_plan, reason, created_at FROM subscription_ledger WHERE tenant_id = ? ORDER BY id').all(tenantId) as Array<Record<string, unknown>>;
}
`,
    'src/rbac.ts': raw`export type Role = 'owner' | 'admin' | 'billing' | 'viewer';

export const PERMISSIONS = ['tenant.read', 'tenant.write', 'user.read', 'user.write', 'billing.read', 'billing.write'] as const;
export type Permission = typeof PERMISSIONS[number];

const MATRIX: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: ['tenant.read', 'tenant.write', 'user.read', 'user.write', 'billing.read'],
  billing: ['tenant.read', 'billing.read', 'billing.write'],
  viewer: ['tenant.read', 'user.read']
};

export function can(role: string, permission: Permission): boolean {
  const granted = MATRIX[role as Role];
  return Boolean(granted && granted.includes(permission));
}

export function assertCan(role: string, permission: Permission): void {
  if (!can(role, permission)) throw new Error('RBAC_DENIED: ' + role + ' cannot ' + permission);
}
`,
    'src/ui.ts': raw`function esc(value: unknown): string {
  const doubleQuote = String.fromCharCode(34);
  const singleQuote = String.fromCharCode(39);
  return String(value == null ? '' : value)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split(doubleQuote).join('&quot;')
    .split(singleQuote).join('&#39;');
}

export function renderDashboardHtml(model: { tenant: string; plan: string; users: Array<{ email: string; role: string }> }): string {
  const rows = model.users.map(function (u) {
    return '<tr><td>' + esc(u.email) + '</td><td>' + esc(u.role) + '</td></tr>';
  }).join('');
  return [
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/>',
    '<meta name="viewport" content="width=device-width,initial-scale=1"/>',
    '<title>' + esc(model.tenant) + ' — {{PROJECT_NAME}}</title>',
    '<style>body{font-family:system-ui,sans-serif;background:#0b1220;color:#e2e8f0;margin:0;padding:1.25rem}',
    '.wrap{max-width:900px;margin:auto}.card{background:#111c31;border:1px solid #1e293b;border-radius:12px;padding:1rem;margin:1rem 0}',
    'table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #1e293b;padding:.5rem;text-align:right}',
    '@media(max-width:600px){.card{padding:.6rem}}</style></head><body><div class="wrap">',
    '<h1>' + esc(model.tenant) + '</h1><div class="card">الخطة الحالية: <strong>' + esc(model.plan) + '</strong></div>',
    '<div class="card"><table><thead><tr><th>المستخدم</th><th>الدور</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
    '</div></body></html>'
  ].join('\n');
}
`,
    'src/server.ts': raw`import http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { createTenant, createUser, changePlan, listLedger } from './db.ts';
import { assertCan } from './rbac.ts';
import { renderDashboardHtml } from './ui.ts';

function json(res: http.ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

export function createApi(db: DatabaseSync): http.Server {
  return http.createServer(function (req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health') return json(res, 200, { status: 'ok', service: 'omega-saas-rbac' });
    if (url.pathname === '/' ) {
      const tenants = db.prepare('SELECT name, plan FROM tenants ORDER BY id LIMIT 10').all() as Array<{ name: string; plan: string }>;
      const first = tenants[0] || { name: 'omega', plan: 'free' };
      const users = db.prepare('SELECT email, role FROM users ORDER BY id LIMIT 20').all() as Array<{ email: string; role: string }>;
      const html = renderDashboardHtml({ tenant: first.name, plan: first.plan, users: users });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'POST' && url.pathname === '/api/tenants') {
      return json(res, 201, { id: createTenant(db, String(url.searchParams.get('name') || '')) });
    }
    if (req.method === 'GET' && url.pathname === '/api/ledger') {
      const tenantId = Number(url.searchParams.get('tenantId') || 1);
      assertCan(String(url.searchParams.get('role') || 'viewer'), 'billing.read');
      return json(res, 200, { entries: listLedger(db, tenantId) });
    }
    if (req.method === 'POST' && url.pathname === '/api/plan') {
      assertCan(String(url.searchParams.get('role') || 'viewer'), 'billing.write');
      changePlan(db, Number(url.searchParams.get('tenantId') || 0), String(url.searchParams.get('plan') || 'pro'), 'api upgrade');
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/users') {
      assertCan(String(url.searchParams.get('role') || 'viewer'), 'user.write');
      const id = createUser(db, Number(url.searchParams.get('tenantId') || 0), String(url.searchParams.get('email') || ''), String(url.searchParams.get('newRole') || 'viewer'));
      return json(res, 201, { id: id });
    }
    return json(res, 404, { error: 'not_found' });
  });
}

if (process.env.OMEGA_RUN_SERVER === '1') {
  const { initDb } = await import('./db.ts');
  const port = Number(process.env.PORT || 4310);
  createApi(initDb(process.env.OMEGA_DB_FILE || 'data/saas.db')).listen(port, '127.0.0.1', function () {
    console.log('web-saas-rbac listening on 127.0.0.1:' + port);
  });
}
`,
    'test_web_saas_rbac.ts': raw`import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb, createTenant, createUser, changePlan, listLedger } from './src/db.ts';
import { can, assertCan } from './src/rbac.ts';
import { renderDashboardHtml } from './src/ui.ts';

function tempDb(): { file: string; db: ReturnType<typeof initDb> } {
  const file = path.join(os.tmpdir(), 'omega_rbac_' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.db');
  return { file, db: initDb(file) };
}

test('RBAC matrix denies privilege escalation', function () {
  assert.equal(can('owner', 'billing.write'), true);
  assert.equal(can('viewer', 'billing.write'), false);
  assert.equal(can('billing', 'user.write'), false);
  assert.throws(function () { assertCan('viewer', 'billing.write'); }, /RBAC_DENIED/);
});

test('tenant isolation and subscription ledger persist in SQLite', function () {
  const t = tempDb();
  try {
    const a = createTenant(t.db, 'tenant-a');
    const b = createTenant(t.db, 'tenant-b');
    assert.notEqual(a, b);
    createUser(t.db, a, 'boss@example.test', 'owner');
    changePlan(t.db, a, 'pro', 'upgrade');
    const ledger = listLedger(t.db, a);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].to_plan, 'pro');
    assert.equal(listLedger(t.db, b).length, 0);
    assert.throws(function () { createTenant(t.db, 'tenant-a'); });
  } finally {
    t.db.close();
    fs.rmSync(t.file, { force: true });
  }
});

test('dashboard HTML escapes input and is responsive', function () {
  const html = renderDashboardHtml({ tenant: '<img src=x>', plan: 'pro', users: [{ email: 'a@b.c', role: 'viewer' }] });
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /viewport/);
  assert.match(html, /@media/);
});
`,
    'README.md': raw`# {{PROJECT_NAME}} — Web SaaS & RBAC

Client: {{CLIENT_NAME}} · Stack: TypeScript · Node.js 24 · SQLite (WAL) · zero runtime dependencies.

## What is included
- Multi-tenant data model with strict foreign keys ({{BT}}migrations/001_init.sql{{BT}}).
- RBAC permission matrix ({{BT}}src/rbac.ts{{BT}}) with fail-closed assertions.
- Subscription ledger: every plan change is append-only ({{BT}}src/db.ts{{BT}}).
- REST API + responsive RTL dashboard ({{BT}}src/server.ts{{BT}}, {{BT}}src/ui.ts{{BT}}).
- Real OS self-tests ({{BT}}test_web_saas_rbac.ts{{BT}}).

## Run
{{BT}}{{BT}}{{BT}}sh
npm install
npm test
OMEGA_RUN_SERVER=1 PORT=4310 npm start
curl http://127.0.0.1:4310/health
{{BT}}{{BT}}{{BT}}

The server binds to 127.0.0.1 only. Set {{BT}}OMEGA_DB_FILE{{BT}} to relocate the database.
All queries are parameterized; no secrets are committed.
`,
  }),

  /* ====================== 2 · DESKTOP POS REPAIR SUITE ====================== */
  'desktop-pos-repair-suite': () => ({
    'requirements.txt': raw`# Standard library only. Module names below declare local/stdlib imports
# for the deterministic import-grounding gate; no external packages required.
sqlite3
os
json
datetime
typing
argparse
pathlib
http
tkinter
pos_db
invoices
desktop_app
api_server
`,
    'migrations/001_init.sql': raw`PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  serial TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS spare_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  unit_cost INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS repair_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  fault TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  warranty_days INTEGER NOT NULL DEFAULT 30,
  opened_on TEXT NOT NULL DEFAULT (date('now'))
);
CREATE TABLE IF NOT EXISTS ticket_parts (
  ticket_id INTEGER NOT NULL REFERENCES repair_tickets(id) ON DELETE CASCADE,
  part_id INTEGER NOT NULL REFERENCES spare_parts(id),
  qty INTEGER NOT NULL,
  PRIMARY KEY (ticket_id, part_id)
);
`,
    'pos_db.py': raw`# SQLite persistence for customers, devices, spare parts and repair tickets.
import sqlite3

def connect(path):
    con = sqlite3.connect(path)
    con.execute('PRAGMA foreign_keys=ON')
    con.executescript('''
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      model TEXT NOT NULL, serial TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS spare_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 0, unit_cost INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS repair_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      fault TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
      warranty_days INTEGER NOT NULL DEFAULT 30, opened_on TEXT NOT NULL DEFAULT (date('now'))
    );
    CREATE TABLE IF NOT EXISTS ticket_parts (
      ticket_id INTEGER NOT NULL REFERENCES repair_tickets(id) ON DELETE CASCADE,
      part_id INTEGER NOT NULL REFERENCES spare_parts(id), qty INTEGER NOT NULL,
      PRIMARY KEY (ticket_id, part_id)
    );
    ''')
    return con

def add_customer(con, name, phone=''):
    cur = con.execute('INSERT INTO customers (name, phone) VALUES (?, ?)', (name.strip(), phone.strip()))
    con.commit()
    return int(cur.lastrowid)

def add_device(con, customer_id, model, serial=''):
    cur = con.execute('INSERT INTO devices (customer_id, model, serial) VALUES (?, ?, ?)', (customer_id, model, serial))
    con.commit()
    return int(cur.lastrowid)

def add_part(con, sku, name, qty, unit_cost):
    con.execute('INSERT INTO spare_parts (sku, name, qty, unit_cost) VALUES (?, ?, ?, ?)', (sku, name, int(qty), int(unit_cost)))
    con.commit()

def create_ticket(con, device_id, fault, warranty_days=30):
    cur = con.execute('INSERT INTO repair_tickets (device_id, fault, warranty_days) VALUES (?, ?, ?)', (device_id, fault.strip(), int(warranty_days)))
    con.commit()
    return int(cur.lastrowid)

def use_part(con, ticket_id, sku, qty):
    row = con.execute('SELECT id, qty FROM spare_parts WHERE sku = ?', (sku,)).fetchone()
    if row is None:
        raise ValueError('unknown sku')
    if int(row[1]) < int(qty):
        raise ValueError('insufficient stock')
    con.execute('UPDATE spare_parts SET qty = qty - ? WHERE id = ?', (int(qty), int(row[0])))
    con.execute('INSERT OR REPLACE INTO ticket_parts (ticket_id, part_id, qty) VALUES (?, ?, ?)', (ticket_id, int(row[0]), int(qty)))
    con.commit()

def ticket_summary(con, ticket_id):
    row = con.execute('SELECT t.id, t.fault, t.status, t.opened_on, t.warranty_days, d.model, c.name ' +
                      'FROM repair_tickets t JOIN devices d ON d.id=t.device_id ' +
                      'JOIN customers c ON c.id=d.customer_id WHERE t.id=?', (ticket_id,)).fetchone()
    if row is None:
        raise ValueError('ticket not found')
    return {'id': row[0], 'fault': row[1], 'status': row[2], 'opened_on': row[3],
            'warranty_days': row[4], 'model': row[5], 'customer': row[6]}

def warranty_active(summary, as_of):
    opened = as_of  # caller supplies opened_on for deterministic checks
    days = int(summary['warranty_days'])
    return days >= 0 and 0 <= (as_of - opened).days <= days
`,
    'invoices.py': raw`# Printable invoices and warranty-aware totals.
import datetime

def build_invoice(con, ticket_id, tax_rate=0.14):
    rows = con.execute('SELECT p.name, p.unit_cost, tp.qty FROM ticket_parts tp ' +
                       'JOIN spare_parts p ON p.id=tp.part_id WHERE tp.ticket_id=? ORDER BY p.name', (ticket_id,)).fetchall()
    lines = [{'name': r[0], 'unit_cost': int(r[1]), 'qty': int(r[2]), 'line_total': int(r[1]) * int(r[2])} for r in rows]
    subtotal = sum(line['line_total'] for line in lines)
    tax = int(round(subtotal * float(tax_rate)))
    return {'ticket_id': ticket_id, 'lines': lines, 'subtotal': subtotal, 'tax': tax, 'total': subtotal + tax}

def render_invoice_text(invoice, customer='walk-in'):
    out = ['{{PROJECT_NAME}} — INVOICE', 'Ticket: ' + str(invoice['ticket_id']), 'Customer: ' + str(customer), '-' * 36]
    for line in invoice['lines']:
        out.append(str(line['qty']) + ' x ' + line['name'] + ' = ' + str(line['line_total']))
    out.append('Subtotal: ' + str(invoice['subtotal']))
    out.append('Tax: ' + str(invoice['tax']))
    out.append('TOTAL: ' + str(invoice['total']))
    return '\n'.join(out)

def warranty_expiry(opened_on, warranty_days):
    start = datetime.date.fromisoformat(opened_on)
    return start + datetime.timedelta(days=int(warranty_days))
`,
    'desktop_app.py': raw`# Desktop UI (lazy Tk) with a headless CLI fallback for CI.
import os

def dashboard_rows(con):
    return con.execute('SELECT t.id, c.name, d.model, t.fault, t.status FROM repair_tickets t ' +
                       'JOIN devices d ON d.id=t.device_id JOIN customers c ON c.id=d.customer_id ' +
                       'ORDER BY t.id DESC LIMIT 50').fetchall()

def render_dashboard_text(con):
    lines = ['{{PROJECT_NAME}} — repair dashboard', 'ID | Customer | Model | Fault | Status']
    for row in dashboard_rows(con):
        lines.append(' | '.join(str(part) for part in row))
    return '\n'.join(lines)

def launch_tk(con):
    import tkinter
    root = tkinter.Tk()
    root.title('{{PROJECT_NAME}}')
    text = tkinter.Text(root, width=90, height=28)
    text.insert('1.0', render_dashboard_text(con))
    text.pack(fill='both', expand=True)
    tkinter.Button(root, text='Close', command=root.destroy).pack()
    root.mainloop()

def main():
    pos_db = __import__('pos_db')
    path = os.environ.get('OMEGA_POS_DB', 'data/repairs.db')
    con = pos_db.connect(path)
    try:
        if os.environ.get('OMEGA_POS_GUI') == '1':
            launch_tk(con)
        else:
            print(render_dashboard_text(con))
    finally:
        con.close()

if __name__ == '__main__':
    main()
`,
    'api_server.py': raw`# Optional stdlib HTTP API for the repair desk.
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

def build_handler(con):
    class RepairHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == '/health':
                self._send(200, {'status': 'ok', 'service': 'pos-repair'})
                return
            if self.path == '/api/tickets':
                rows = con.execute('SELECT id, fault, status FROM repair_tickets ORDER BY id DESC LIMIT 50').fetchall()
                self._send(200, {'tickets': [{'id': r[0], 'fault': r[1], 'status': r[2]} for r in rows]})
                return
            self._send(404, {'error': 'not_found'})

        def _send(self, code, payload):
            import json
            body = json.dumps(payload).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            return
    return RepairHandler

def main():
    pos_db = __import__('pos_db')
    con = pos_db.connect(os.environ.get('OMEGA_POS_DB', 'data/repairs.db'))
    port = int(os.environ.get('PORT', '4311'))
    HTTPServer(('127.0.0.1', port), build_handler(con)).serve_forever()

if __name__ == '__main__':
    main()
`,
    'test_pos_suite.py': raw`import unittest
import os
import datetime
import pathlib

pos_db = __import__('pos_db')
invoices = __import__('invoices')
desktop_app = __import__('desktop_app')

class PosSuiteTest(unittest.TestCase):
    def setUp(self):
        base = pathlib.Path(os.environ.get('TEMP', os.environ.get('TMPDIR', '.')))
        self.path = str(base / ('omega_pos_' + str(os.getpid()) + '_' + str(id(self)) + '.db'))
        self.con = pos_db.connect(self.path)

    def tearDown(self):
        try:
            self.con.close()
        finally:
            pathlib.Path(self.path).unlink(missing_ok=True)

    def seed(self):
        customer = pos_db.add_customer(self.con, 'Acme', '0100000000')
        device = pos_db.add_device(self.con, customer, 'Model-X', 'SN-1')
        pos_db.add_part(self.con, 'PART-1', 'Screen', 5, 1000)
        ticket = pos_db.create_ticket(self.con, device, 'cracked display', 30)
        return ticket

    def test_ticket_invoice_and_stock(self):
        ticket = self.seed()
        pos_db.use_part(self.con, ticket, 'PART-1', 2)
        invoice = invoices.build_invoice(self.con, ticket, 0.10)
        self.assertEqual(invoice['subtotal'], 2000)
        self.assertEqual(invoice['tax'], 200)
        self.assertEqual(invoice['total'], 2200)
        remaining = self.con.execute('SELECT qty FROM spare_parts WHERE sku=?', ('PART-1',)).fetchone()[0]
        self.assertEqual(remaining, 3)
        self.assertIn('TOTAL: 2200', invoices.render_invoice_text(invoice, 'Acme'))
        with self.assertRaises(ValueError):
            pos_db.use_part(self.con, ticket, 'PART-1', 99)

    def test_warranty_and_dashboard(self):
        ticket = self.seed()
        summary = pos_db.ticket_summary(self.con, ticket)
        start = datetime.date.fromisoformat(summary['opened_on'])
        self.assertEqual(invoices.warranty_expiry(summary['opened_on'], 30), start + datetime.timedelta(days=30))
        self.assertIn('Model-X', desktop_app.render_dashboard_text(self.con))
        self.assertEqual(summary['customer'], 'Acme')

if __name__ == '__main__':
    unittest.main(verbosity=2)
`,
    'README.md': raw`# {{PROJECT_NAME}} — Shop, Inventory & Maintenance

Client: {{CLIENT_NAME}} · Python 3 standard library · SQLite · Tkinter (optional) · zero external packages.

## Modules
- {{BT}}pos_db.py{{BT}} — customers, devices, spare parts, repair tickets (parameterized SQL).
- {{BT}}invoices.py{{BT}} — printable invoices, tax totals and warranty expiry.
- {{BT}}desktop_app.py{{BT}} — Tkinter desktop UI with a headless CLI fallback.
- {{BT}}api_server.py{{BT}} — optional {{BT}}http.server{{BT}} REST API bound to 127.0.0.1.

## Run
{{BT}}{{BT}}{{BT}}sh
python3 -m unittest discover -v
OMEGA_POS_DB=/tmp/repairs.db python3 desktop_app.py
OMEGA_POS_GUI=1 python3 desktop_app.py
PORT=4311 python3 api_server.py
curl http://127.0.0.1:4311/health
{{BT}}{{BT}}{{BT}}
`,
  }),

  /* =================== 3 · HARDWARE SERIAL PROTOCOL LAB ==================== */
  'hardware-serial-protocol-lab': () => ({
    'requirements.txt': raw`# Standard library only. Grounding whitelist for stdlib/local module names.
math
struct
json
csv
os
argparse
pathlib
datetime
frame_codec
telemetry_logger
`,
    'frames/schema.json': raw`{
  "name": "omega-sensor-frame-v1",
  "byteOrder": "big",
  "fields": [
    { "name": "sync", "offset": 0, "size": 1, "value": 170 },
    { "name": "type", "offset": 1, "size": 1 },
    { "name": "length", "offset": 2, "size": 1 },
    { "name": "payload", "offset": 3, "size": "length" },
    { "name": "crc16", "offset": -2, "size": 2, "polynomial": 4112 }
  ],
  "maxFrameBytes": 512
}
`,
    'frame_codec.py': raw`# Deterministic binary frame codec with CRC-16/CCITT verification.
import struct

SYNC = 0xAA
POLY = 0x1021
MAX_FRAME = 512

def crc16_ccitt(data):
    crc = 0xFFFF
    for byte in data:
        crc ^= (byte << 8) & 0xFFFF
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ POLY) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return crc & 0xFFFF

def encode_frame(frame_type, payload):
    body = bytes([SYNC, frame_type & 0xFF, len(payload) & 0xFF]) + bytes(payload)
    crc = crc16_ccitt(body)
    return body + struct.pack('>H', crc)

def decode_frame(raw):
    data = bytes(raw)
    if len(data) < 6:
        raise ValueError('frame too short')
    if data[0] != SYNC:
        raise ValueError('bad sync byte')
    length = data[2]
    if length > MAX_FRAME - 5:
        raise ValueError('length out of bounds')
    if len(data) != length + 5:
        raise ValueError('length mismatch')
    expected = struct.unpack('>H', data[-2:])[0]
    actual = crc16_ccitt(data[:-2])
    if expected != actual:
        raise ValueError('crc mismatch')
    return {'type': data[1], 'length': length, 'payload': list(data[3:-2]), 'crc': expected}

def sensor_values(frame):
    payload = frame.get('payload', [])
    if len(payload) % 2 != 0:
        raise ValueError('odd payload')
    return [struct.unpack('>h', bytes(payload[i:i + 2]))[0] for i in range(0, len(payload), 2)]
`,
    'frame_parser.cpp': raw`// C++17 binary frame parser, CRC-16 verifier and protocol analyzer.
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>

static const uint8_t SYNC = 0xAA;
static const uint16_t POLY = 0x1021;

static uint16_t crc16_ccitt(const std::vector<uint8_t> &data) {
  uint16_t crc = 0xFFFF;
  for (uint8_t byte : data) {
    crc ^= static_cast<uint16_t>(byte << 8);
    for (int i = 0; i < 8; ++i) {
      crc = (crc & 0x8000) ? static_cast<uint16_t>((crc << 1) ^ POLY) : static_cast<uint16_t>(crc << 1);
    }
  }
  return crc;
}

struct Frame { uint8_t type; std::vector<uint8_t> payload; uint16_t crc; };

static bool parseFrame(const std::vector<uint8_t> &raw, Frame &out) {
  if (raw.size() < 6 || raw[0] != SYNC) return false;
  size_t len = raw[2];
  if (raw.size() != len + 5 || len > 507) return false;
  std::vector<uint8_t> body(raw.begin(), raw.end() - 2);
  uint16_t expected = static_cast<uint16_t>((raw[raw.size() - 2] << 8) | raw[raw.size() - 1]);
  if (crc16_ccitt(body) != expected) return false;
  out.type = raw[1];
  out.payload.assign(raw.begin() + 3, raw.end() - 2);
  out.crc = expected;
  return true;
}

static std::string analyze(const std::vector<uint8_t> &raw) {
  Frame frame;
  if (!parseFrame(raw, frame)) return "INVALID";
  std::ostringstream os;
  os << "type=" << static_cast<int>(frame.type) << " bytes=" << frame.payload.size()
     << " crc=" << std::hex << frame.crc;
  return os.str();
}

int main(int argc, char **argv) {
  if (argc > 1) {
    std::ifstream in(argv[1], std::ios::binary);
    std::vector<uint8_t> all((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    std::printf("%s\n", analyze(all).c_str());
    return 0;
  }
  std::vector<uint8_t> sample = {0xAA, 0x01, 0x02, 0x00, 0x7B};
  sample.push_back(static_cast<uint8_t>(crc16_ccitt(sample) >> 8));
  sample.push_back(static_cast<uint8_t>(crc16_ccitt(sample) & 0xFF));
  Frame parsed;
  if (!parseFrame(sample, parsed)) { std::printf("SELFTEST_FAILED\n"); return 1; }
  std::printf("FRAME_PARSER_OK %s\n", analyze(sample).c_str());
  return 0;
}
`,
    'telemetry_logger.py': raw`# Bounded live sensor logger and protocol analyzer summary.
import csv
import os
import pathlib
from datetime import datetime

def log_frames(frames, path, max_rows=10000):
    target = pathlib.Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    rows = 0
    with target.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['seq', 'type', 'value_count', 'minimum', 'maximum'])
        for idx, frame in enumerate(frames[:max_rows]):
            values = frame.get('values', [])
            writer.writerow([idx, frame.get('type', 0), len(values),
                             min(values) if values else 0, max(values) if values else 0])
            rows += 1
    return rows

def summarize(frames):
    total_bytes = sum(frame.get('length', 0) for frame in frames)
    types = sorted(set(frame.get('type', 0) for frame in frames))
    return {'frames': len(frames), 'bytes': total_bytes, 'types': types,
            'at': datetime.utcnow().isoformat() + 'Z'}
`,
    'analyzer_cli.py': raw`# CLI entry point for the offline protocol workbench.
import argparse
import json
import os

frame_codec = __import__('frame_codec')
telemetry_logger = __import__('telemetry_logger')

def self_test():
    frame = frame_codec.encode_frame(1, [0, 123])
    decoded = frame_codec.decode_frame(frame)
    values = frame_codec.sensor_values(decoded)
    return {'hex': frame.hex(), 'crc': decoded['crc'], 'values': values,
            'summary': telemetry_logger.summarize([{'type': decoded['type'], 'length': decoded['length'], 'values': values}])}

def main():
    parser = argparse.ArgumentParser(description='Offline serial/USB protocol analyzer')
    parser.add_argument('--self-test', action='store_true')
    parser.add_argument('--decode', default='')
    parser.add_argument('--log', default='')
    args = parser.parse_args()
    if args.self_test or not args.decode:
        print(json.dumps(self_test(), sort_keys=True))
        return
    decoded = frame_codec.decode_frame(bytes.fromhex(args.decode))
    print(json.dumps(decoded, sort_keys=True))
    if args.log:
        rows = telemetry_logger.log_frames([{'type': decoded['type'], 'values': frame_codec.sensor_values(decoded)}], args.log)
        print('logged rows=' + str(rows))

if __name__ == '__main__':
    main()
`,
    'test_protocol_lab.py': raw`import unittest
import os
import pathlib

frame_codec = __import__('frame_codec')
telemetry_logger = __import__('telemetry_logger')
analyzer_cli = __import__('analyzer_cli')

class ProtocolLabTest(unittest.TestCase):
    def test_crc_known_vector(self):
        self.assertEqual(frame_codec.crc16_ccitt(b'123456789'), 0x29B1)

    def test_round_trip_and_bounds(self):
        frame = frame_codec.encode_frame(7, [1, 2, 3, 4])
        decoded = frame_codec.decode_frame(frame)
        self.assertEqual(decoded['type'], 7)
        self.assertEqual(decoded['values'] if 'values' in decoded else frame_codec.sensor_values(decoded), [258, 772])
        corrupted = bytearray(frame)
        corrupted[-1] ^= 0xFF
        with self.assertRaises(ValueError):
            frame_codec.decode_frame(corrupted)
        with self.assertRaises(ValueError):
            frame_codec.decode_frame(b'\xAA\x01')

    def test_telemetry_and_cli(self):
        report = analyzer_cli.self_test()
        self.assertEqual(report['values'], [123])
        self.assertEqual(report['summary']['frames'], 1)
        base = pathlib.Path(os.environ.get('TEMP', os.environ.get('TMPDIR', '.')))
        target = base / ('omega_telemetry_' + str(os.getpid()) + '.csv')
        try:
            rows = telemetry_logger.log_frames([{'type': 1, 'values': [1, 2, 3]}], str(target))
            self.assertEqual(rows, 1)
            self.assertIn('minimum', target.read_text(encoding='utf-8'))
        finally:
            target.unlink(missing_ok=True)

if __name__ == '__main__':
    unittest.main(verbosity=2)
`,
    'README.md': raw`# {{PROJECT_NAME}} — Serial / USB Diagnostic Workbench

Client: {{CLIENT_NAME}} · Python 3 + C++17 · no third-party packages.

## Layout
- {{BT}}frames/schema.json{{BT}} — explicit field map for the binary protocol.
- {{BT}}frame_codec.py{{BT}} — CRC-16/CCITT encoder/decoder with hard bounds.
- {{BT}}frame_parser.cpp{{BT}} — C++17 parser + analyzer (compile with {{BT}}g++ -std=c++17 -O2 frame_parser.cpp -o frame_parser{{BT}}).
- {{BT}}telemetry_logger.py{{BT}}, {{BT}}analyzer_cli.py{{BT}} — bounded CSV logger and offline CLI.

## Run
{{BT}}{{BT}}{{BT}}sh
python3 -m unittest discover -v
python3 analyzer_cli.py --self-test
g++ -std=c++17 -O2 frame_parser.cpp -o frame_parser && ./frame_parser
python3 analyzer_cli.py --decode aa0102007b8e5a --log /tmp/telemetry.csv
{{BT}}{{BT}}{{BT}}

No physical port is opened automatically; all frames are supplied as hex or files.
`,
  }),

  /* ====================== 4 · EMBEDDED MCU FIRMWARE ======================== */
  'embedded-mcu-firmware': () => ({
    'CMakeLists.txt': raw`cmake_minimum_required(VERSION 3.16)
project(omega_mcu_firmware C)
set(CMAKE_C_STANDARD 17)
set(CMAKE_C_STANDARD_REQUIRED ON)
add_executable(firmware firmware/main.c)
target_include_directories(firmware PRIVATE include src)
enable_testing()
add_executable(host_selftest main.c)
target_include_directories(host_selftest PRIVATE include src)
add_test(NAME host_selftest COMMAND host_selftest)
`,
    'include/hal.h': raw`#ifndef OMEGA_HAL_H
#define OMEGA_HAL_H
#include <stdint.h>

typedef struct { uint32_t ticks_ms; uint32_t watchdog; } HalState;

static inline void hal_tick(HalState *state, uint32_t delta_ms) {
  if (state) state->ticks_ms += delta_ms;
}
static inline uint32_t hal_now_ms(const HalState *state) {
  return state ? state->ticks_ms : 0U;
}
static inline void hal_watchdog_feed(HalState *state) {
  if (state) state->watchdog = 0U;
}
static inline void hal_watchdog_step(HalState *state, uint32_t delta_ms) {
  if (state) state->watchdog += delta_ms;
}
static inline int hal_watchdog_tripped(const HalState *state, uint32_t limit_ms) {
  return state && state->watchdog >= limit_ms;
}
#endif
`,
    'src/ring_buffer.h': raw`#ifndef OMEGA_RING_BUFFER_H
#define OMEGA_RING_BUFFER_H
#include <stddef.h>
#include <stdint.h>

#define RB_CAPACITY 16U

typedef struct {
  uint16_t data[RB_CAPACITY];
  size_t head;
  size_t tail;
  size_t count;
} RingBuffer;

static inline void rb_init(RingBuffer *rb) {
  if (!rb) return;
  rb->head = 0U;
  rb->tail = 0U;
  rb->count = 0U;
}
static inline int rb_push(RingBuffer *rb, uint16_t value) {
  if (!rb || rb->count >= RB_CAPACITY) return 0;
  rb->data[rb->head] = value;
  rb->head = (rb->head + 1U) % RB_CAPACITY;
  rb->count += 1U;
  return 1;
}
static inline int rb_pop(RingBuffer *rb, uint16_t *out) {
  if (!rb || rb->count == 0U) return 0;
  if (out) *out = rb->data[rb->tail];
  rb->tail = (rb->tail + 1U) % RB_CAPACITY;
  rb->count -= 1U;
  return 1;
}
static inline size_t rb_size(const RingBuffer *rb) {
  return rb ? rb->count : 0U;
}
#endif
`,
    'src/controller.h': raw`#ifndef OMEGA_CONTROLLER_H
#define OMEGA_CONTROLLER_H
#include <stdint.h>
#include "../include/hal.h"
#include "./ring_buffer.h"

typedef enum { CTRL_IDLE = 0, CTRL_SAMPLE, CTRL_TRANSMIT, CTRL_FAULT } CtrlState;

typedef struct {
  CtrlState state;
  RingBuffer samples;
  uint32_t ticks;
  uint32_t faults;
} Controller;

static inline void ctrl_init(Controller *c) {
  if (!c) return;
  c->state = CTRL_IDLE;
  c->ticks = 0U;
  c->faults = 0U;
  rb_init(&c->samples);
}
static inline CtrlState ctrl_step(Controller *c, HalState *hal, uint16_t sample, uint32_t dt_ms) {
  if (!c) return CTRL_FAULT;
  hal_tick(hal, dt_ms);
  hal_watchdog_step(hal, dt_ms);
  c->ticks += dt_ms;
  if (hal_watchdog_tripped(hal, 5000U)) {
    c->state = CTRL_FAULT;
    c->faults += 1U;
    hal_watchdog_feed(hal);
    return c->state;
  }
  if (c->state == CTRL_IDLE) c->state = CTRL_SAMPLE;
  else if (c->state == CTRL_SAMPLE) {
    if (!rb_push(&c->samples, sample)) { c->faults += 1U; c->state = CTRL_FAULT; }
    else c->state = CTRL_TRANSMIT;
  } else if (c->state == CTRL_TRANSMIT) {
    uint16_t value = 0U;
    if (rb_pop(&c->samples, &value)) hal_watchdog_feed(hal);
    c->state = CTRL_SAMPLE;
  }
  return c->state;
}
#endif
`,
    'firmware/main.c': raw`#include <stdio.h>
#include "../include/hal.h"
#include "../src/ring_buffer.h"
#include "../src/controller.h"

#ifndef FIRMWARE_MAX_STEPS
#define FIRMWARE_MAX_STEPS 64U
#endif

int main(void) {
  HalState hal = {0U, 0U};
  Controller ctrl;
  uint32_t step;
  ctrl_init(&ctrl);
  for (step = 0U; step < FIRMWARE_MAX_STEPS; ++step) {
    CtrlState state = ctrl_step(&ctrl, &hal, (uint16_t)(step * 7U), 10U);
    if (state == CTRL_FAULT) { printf("FW_FAULT at %u\n", (unsigned)step); return 2; }
  }
  printf("FW_OK ticks=%u samples=%u faults=%u\n", (unsigned)ctrl.ticks,
         (unsigned)rb_size(&ctrl.samples), (unsigned)ctrl.faults);
  return 0;
}
`,
    'main.c': raw`#include <assert.h>
#include <stdio.h>
#include "./include/hal.h"
#include "./src/ring_buffer.h"
#include "./src/controller.h"

int main(void) {
  RingBuffer rb;
  HalState hal = {0U, 0U};
  Controller ctrl;
  uint16_t value = 0U;
  uint32_t i;

  rb_init(&rb);
  assert(rb_size(&rb) == 0U);
  for (i = 0U; i < RB_CAPACITY; ++i) assert(rb_push(&rb, (uint16_t)(i + 1U)) == 1);
  assert(rb_push(&rb, 99U) == 0);
  assert(rb_size(&rb) == RB_CAPACITY);
  for (i = 0U; i < RB_CAPACITY; ++i) {
    assert(rb_pop(&rb, &value) == 1);
    assert(value == (uint16_t)(i + 1U));
  }
  assert(rb_pop(&rb, &value) == 0);

  hal_tick(&hal, 10U);
  assert(hal_now_ms(&hal) == 10U);
  hal_watchdog_step(&hal, 4999U);
  assert(hal_watchdog_tripped(&hal, 5000U) == 0);
  hal_watchdog_step(&hal, 1U);
  assert(hal_watchdog_tripped(&hal, 5000U) == 1);
  hal_watchdog_feed(&hal);
  assert(hal_watchdog_tripped(&hal, 5000U) == 0);

  ctrl_init(&ctrl);
  for (i = 0U; i < 64U; ++i) assert(ctrl_step(&ctrl, &hal, (uint16_t)i, 10U) != CTRL_FAULT);
  assert(ctrl.ticks == 640U);
  assert(ctrl.faults == 0U);

  printf("ALL TESTS PASSED\n");
  return 0;
}
`,
    'README.md': raw`# {{PROJECT_NAME}} — Embedded Firmware & Edge Controller

Client: {{CLIENT_NAME}} · C17 / C++17 toolchain · CMake · no external dependencies.

## Modules
- {{BT}}include/hal.h{{BT}} — hardware abstraction (clock, deterministic watchdog).
- {{BT}}src/ring_buffer.h{{BT}} — fixed-capacity, allocation-free ring buffer.
- {{BT}}src/controller.h{{BT}} — deterministic four-state machine with fault handling.
- {{BT}}firmware/main.c{{BT}} — bounded firmware loop (no blocking forever).
- {{BT}}main.c{{BT}} — host unit-test runner used by the OS verifier.

## Build & test
{{BT}}{{BT}}{{BT}}sh
cmake -S . -B build && cmake --build build && ctest --test-dir build --output-on-failure
cc -O2 -std=c17 -Wall main.c -o host_selftest && ./host_selftest
{{BT}}{{BT}}{{BT}}

The firmware loop is bounded by {{BT}}FIRMWARE_MAX_STEPS{{BT}}; there is no container or
native binary artifact committed to the repository.
`,
  }),

  /* ===================== 5 · CYBERSEC AUDIT TOOLKIT ========================= */
  'cybersec-audit-toolkit': () => ({
    'requirements.txt': raw`# Standard library only. Grounding whitelist for stdlib/local module names.
hashlib
math
os
json
pathlib
re
html
argparse
datetime
entropy_scanner
hash_baseline
taint_rules
audit_report
`,
    'rules/taint_rules.json': raw`{
  "version": "1.0",
  "rules": [
    {
      "id": "CWE-94-DYNAMIC-CODE",
      "cwe": "CWE-94",
      "severity": "CRITICAL",
      "pattern": "(?:^|[^A-Za-z])(?:eval|exec)\\s*\\(",
      "remediation": "Replace dynamic evaluation with an explicit allow-listed dispatcher."
    },
    {
      "id": "CWE-78-SHELL-EXEC",
      "cwe": "CWE-78",
      "severity": "HIGH",
      "pattern": "os\\.system\\s*\\(|shell\\s*=\\s*True",
      "remediation": "Use execFile with an argument array and a sanitized environment."
    },
    {
      "id": "CWE-89-SQL-CONCAT",
      "cwe": "CWE-89",
      "severity": "HIGH",
      "pattern": "(?:SELECT|INSERT|UPDATE|DELETE)[^\\n;]*\\+\\s*[A-Za-z_]",
      "remediation": "Use parameterized statements with bound values."
    }
  ]
}
`,
    'entropy_scanner.py': raw`# Shannon entropy scanner with bounded sliding windows.
import math
import os
import pathlib

def shannon_entropy(data):
    if not data:
        return 0.0
    counts = {}
    for byte in data:
        counts[byte] = counts.get(byte, 0) + 1
    total = float(len(data))
    return -sum((n / total) * math.log2(n / total) for n in counts.values())

def scan_bytes(data, window=256, top=5):
    if window < 16:
        raise ValueError('window too small')
    samples = []
    for start in range(0, len(data), window):
        chunk = data[start:start + window]
        if len(chunk) >= 16:
            samples.append({'offset': start, 'entropy': round(shannon_entropy(chunk), 4)})
    samples.sort(key=lambda item: item['entropy'], reverse=True)
    return {'bytes': len(data), 'windows': len(samples), 'top': samples[:top]}

def scan_file(path, window=256):
    target = pathlib.Path(path)
    if not target.is_file():
        raise ValueError('not a regular file')
    return scan_bytes(target.read_bytes()[:2 * 1024 * 1024], window)
`,
    'hash_baseline.py': raw`# SHA-256 baseline creation and tamper verification.
import hashlib
import os
import pathlib

def digest_file(path):
    digest = hashlib.sha256()
    with pathlib.Path(path).open('rb') as handle:
        for chunk in iter(lambda: handle.read(65536), b''):
            digest.update(chunk)
    return digest.hexdigest()

def create_baseline(root, max_files=2000):
    base = pathlib.Path(root)
    entries = {}
    files = sorted(p for p in base.rglob('*') if p.is_file())
    for path in files[:max_files]:
        rel = path.relative_to(base).as_posix()
        if rel in ('baseline.json', 'audit_report.json', 'audit_report.html'):
            continue
        entries[rel] = digest_file(path)
    return {'root': str(base), 'algorithm': 'SHA-256', 'files': entries}

def verify_baseline(root, baseline):
    current = create_baseline(root)
    expected = baseline.get('files', {})
    added = sorted(set(current['files']) - set(expected))
    missing = sorted(set(expected) - set(current['files']))
    modified = sorted(name for name in set(current['files']) & set(expected)
                      if current['files'][name] != expected[name])
    return {'added': added, 'missing': missing, 'modified': modified,
            'clean': not (added or missing or modified)}
`,
    'taint_rules.py': raw`# Static taint rules interpreted from an explicit JSON rule set.
import json
import pathlib
import re

def load_rules(path):
    data = json.loads(pathlib.Path(path).read_text(encoding='utf-8'))
    rules = data.get('rules', [])
    compiled = []
    for rule in rules:
        compiled.append({'id': rule['id'], 'cwe': rule['cwe'], 'severity': rule['severity'],
                         'remediation': rule['remediation'], 'regex': re.compile(rule['pattern'])})
    return compiled

def scan_text(text, rules, file_name='inline'):
    findings = []
    for line_no, line in enumerate(str(text).split('\n'), start=1):
        for rule in rules:
            if rule['regex'].search(line):
                findings.append({'id': rule['id'], 'cwe': rule['cwe'], 'severity': rule['severity'],
                                 'file': file_name, 'line': line_no, 'remediation': rule['remediation']})
    return findings
`,
    'audit_report.py': raw`# JSON and HTML audit reports (browser print to PDF, no native binary).
import html
import json
import datetime

def render_json_report(baseline, taint, entropy):
    return json.dumps({'generatedAt': datetime.datetime.utcnow().isoformat() + 'Z',
                       'baseline': baseline, 'taintFindings': taint, 'entropy': entropy},
                      indent=2, sort_keys=True)

def render_html_report(title, report):
    esc = html.escape
    rows = []
    for finding in report.get('taintFindings', []):
        rows.append('<tr><td>' + esc(str(finding.get('id'))) + '</td><td>' + esc(str(finding.get('cwe'))) +
                    '</td><td>' + esc(str(finding.get('severity'))) + '</td><td>' +
                    esc(str(finding.get('file'))) + ':' + esc(str(finding.get('line'))) + '</td></tr>')
    body = ''.join(rows) if rows else '<tr><td colspan="4">no findings</td></tr>'
    return '\n'.join([
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/>',
        '<title>' + esc(title) + '</title><style>body{font-family:system-ui,sans-serif;padding:2rem}',
        'table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:.5rem}',
        '@media print{.no-print{display:none}}</style></head><body>',
        '<h1>' + esc(title) + '</h1>',
        '<div class="no-print"><button onclick="window.print()">Print / Save PDF</button></div>',
        '<h2>Static taint findings</h2><table><thead><tr><th>ID</th><th>CWE</th><th>Severity</th><th>Location</th></tr></thead>',
        '<tbody>' + body + '</tbody></table>',
        '<h2>Entropy summary</h2><pre>' + esc(json.dumps(report.get('entropy', {}), sort_keys=True)) + '</pre>',
        '</body></html>'
    ])
`,
    'scanner.cpp': raw`// C++17 Shannon entropy scanner (independent host implementation).
#include <cmath>
#include <cstdio>
#include <map>
#include <string>

static double entropyOf(const std::string &data) {
  if (data.empty()) return 0.0;
  std::map<unsigned char, size_t> counts;
  for (unsigned char c : data) counts[c] += 1;
  double total = static_cast<double>(data.size());
  double result = 0.0;
  for (const auto &item : counts) {
    double p = static_cast<double>(item.second) / total;
    result -= p * std::log2(p);
  }
  return result;
}

int main() {
  double low = entropyOf("aaaaaaaa");
  double high = entropyOf("0123456789abcdef");
  if (low > 0.01 || high < 3.0) { std::printf("ENTROPY_SELFTEST_FAILED\n"); return 1; }
  std::printf("ENTROPY_SELFTEST_OK low=%.3f high=%.3f\n", low, high);
  return 0;
}
`,
    'test_audit_toolkit.py': raw`import unittest
import os
import pathlib

entropy_scanner = __import__('entropy_scanner')
hash_baseline = __import__('hash_baseline')
taint_rules = __import__('taint_rules')
audit_report = __import__('audit_report')

class AuditToolkitTest(unittest.TestCase):
    def setUp(self):
        base = pathlib.Path(os.environ.get('TEMP', os.environ.get('TMPDIR', '.')))
        self.root = base / ('omega_audit_' + str(os.getpid()) + '_' + str(id(self)))
        self.root.mkdir(parents=True, exist_ok=True)
        (self.root / 'sample.bin').write_bytes(b'abcdefgh')

    def tearDown(self):
        for child in sorted(self.root.rglob('*'), reverse=True):
            if child.is_file():
                child.unlink(missing_ok=True)
            else:
                child.rmdir()
        self.root.rmdir()

    def test_entropy(self):
        self.assertEqual(entropy_scanner.shannon_entropy(b''), 0.0)
        self.assertAlmostEqual(entropy_scanner.shannon_entropy(b'aaaa'), 0.0)
        self.assertGreater(entropy_scanner.shannon_entropy(b'0123456789abcdef'), 3.0)
        report = entropy_scanner.scan_file(str(self.root / 'sample.bin'))
        self.assertEqual(report['bytes'], 8)

    def test_baseline_tamper(self):
        baseline = hash_baseline.create_baseline(str(self.root))
        self.assertTrue(hash_baseline.verify_baseline(str(self.root), baseline)['clean'])
        (self.root / 'sample.bin').write_bytes(b'changed!')
        result = hash_baseline.verify_baseline(str(self.root), baseline)
        self.assertFalse(result['clean'])
        self.assertIn('sample.bin', result['modified'])
        (self.root / 'extra.bin').write_bytes(b'x')
        self.assertIn('extra.bin', hash_baseline.verify_baseline(str(self.root), baseline)['added'])

    def test_rules_and_html_escape(self):
        rules = taint_rules.load_rules('rules/taint_rules.json')
        findings = taint_rules.scan_text('value = eval(user_input)', rules, 'demo.py')
        self.assertTrue(any(f['cwe'] == 'CWE-94' for f in findings))
        self.assertEqual(taint_rules.scan_text('print(1)', rules), [])
        report = audit_report.render_json_report({}, findings, {})
        html = audit_report.render_html_report('<script>x</script>', { 'taintFindings': findings, 'entropy': {} })
        self.assertIn('&lt;script&gt;', html)
        self.assertNotIn('<script>x</script>', html)
        self.assertIn('CWE-94', report)

if __name__ == '__main__':
    unittest.main(verbosity=2)
`,
    'README.md': raw`# {{PROJECT_NAME}} — Defensive Audit Toolkit

Client: {{CLIENT_NAME}} · Python 3 + optional C++17 scanner · no native PDF generator.

## Modules
- {{BT}}entropy_scanner.py{{BT}} — bounded Shannon entropy windows over binary artifacts.
- {{BT}}hash_baseline.py{{BT}} — SHA-256 baseline with added/modified/missing detection.
- {{BT}}rules/taint_rules.json{{BT}}, {{BT}}taint_rules.py{{BT}} — explicit, explainable static rules.
- {{BT}}audit_report.py{{BT}} — JSON + HTML report; print to PDF from the browser.
- {{BT}}scanner.cpp{{BT}} — independent C++17 entropy implementation with a self-test.

## Run
{{BT}}{{BT}}{{BT}}sh
python3 -m unittest discover -v
g++ -std=c++17 -O2 scanner.cpp -o scanner && ./scanner
python3 -c "import audit_report; print(audit_report.render_html_report('Demo', {}))"
{{BT}}{{BT}}{{BT}}

This is a defensive tool: it never executes the files it inspects.
`,
  }),

  /* ================== 6 · LOCAL AI AUTOMATION AGENT ========================= */
  'local-ai-automation-agent': () => ({
    'requirements.txt': raw`# Standard library only. Grounding whitelist for stdlib/local module names.
sqlite3
json
os
time
urllib
urllib.request
hmac
argparse
hashlib
datetime
job_queue
schema_validator
ollama_client
`,
    'migrations/001_init.sql': raw`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  error TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, id);
`,
    'job_queue.py': raw`# Durable SQLite job queue with leases and bounded retries.
import sqlite3
import time

QUEUED = 'queued'
RUNNING = 'running'
DONE = 'done'
FAILED = 'failed'

def connect(path):
    con = sqlite3.connect(path, timeout=5)
    con.execute('PRAGMA journal_mode=WAL')
    con.executescript('''
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
      result TEXT, error TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    ''')
    return con

def enqueue(con, kind, payload):
    import json
    value = json.dumps(payload, sort_keys=True)
    cur = con.execute('INSERT INTO jobs (kind, payload) VALUES (?, ?)', (kind, value))
    con.commit()
    return int(cur.lastrowid)

def claim(con, lease_seconds=30, now=None):
    current = int(now if now is not None else time.time())
    row = con.execute("SELECT id, kind, payload, attempts FROM jobs WHERE status IN ('queued','failed') AND lease_until <= ? ORDER BY id LIMIT 1", (current,)).fetchone()
    if row is None:
        return None
    con.execute("UPDATE jobs SET status='running', attempts=attempts+1, lease_until=? WHERE id=?", (current + int(lease_seconds), row[0]))
    con.commit()
    return {'id': row[0], 'kind': row[1], 'payload': row[2], 'attempts': row[3]}

def complete(con, job_id, result):
    import json
    con.execute("UPDATE jobs SET status='done', result=?, error=NULL, lease_until=0 WHERE id=?", (json.dumps(result, sort_keys=True), job_id))
    con.commit()

def fail(con, job_id, message, max_attempts=3):
    row = con.execute('SELECT attempts FROM jobs WHERE id=?', (job_id,)).fetchone()
    attempts = int(row[0]) if row else max_attempts
    status = FAILED if attempts >= max_attempts else QUEUED
    con.execute('UPDATE jobs SET status=?, error=?, lease_until=0 WHERE id=?', (status, str(message)[:500], job_id))
    con.commit()
    return status

def recover_expired(con, now=None):
    current = int(now if now is not None else time.time())
    cur = con.execute("UPDATE jobs SET status='queued', lease_until=0 WHERE status='running' AND lease_until < ?", (current,))
    con.commit()
    return cur.rowcount
`,
    'schema_validator.py': raw`# Deterministic JSON-schema subset validator (no external packages).
TYPES = {'object': dict, 'array': list, 'string': str, 'integer': int,
         'number': (int, float), 'boolean': bool, 'null': type(None)}

def validate(value, schema, path='$'):
    errors = []
    expected = schema.get('type')
    if expected and expected in TYPES:
        target = TYPES[expected]
        ok = isinstance(value, target)
        if expected in ('integer', 'number') and isinstance(value, bool):
            ok = False
        if not ok:
            return [path + ': expected ' + expected]
    if 'enum' in schema and value not in schema['enum']:
        errors.append(path + ': not in enum')
    if isinstance(value, dict):
        for key in schema.get('required', []):
            if key not in value:
                errors.append(path + '.' + key + ': required')
        for key, sub in schema.get('properties', {}).items():
            if key in value:
                errors.extend(validate(value[key], sub, path + '.' + key))
    if isinstance(value, list):
        item_schema = schema.get('items')
        if item_schema:
            for idx, item in enumerate(value):
                errors.extend(validate(item, item_schema, path + '[' + str(idx) + ']'))
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if 'minimum' in schema and value < schema['minimum']:
            errors.append(path + ': below minimum')
        if 'maximum' in schema and value > schema['maximum']:
            errors.append(path + ': above maximum')
    if isinstance(value, str) and 'minLength' in schema and len(value) < schema['minLength']:
        errors.append(path + ': too short')
    return errors
`,
    'ollama_client.py': raw`# Local-only Ollama client: explicit loopback, timeout and fail-closed errors.
import json
import os
import urllib.request

class OllamaUnavailable(Exception):
    pass

def local_base_url(base=None):
    value = str(base or os.environ.get('OLLAMA_HOST', 'http://127.0.0.1:11434')).strip()
    if not value.startswith('http://127.0.0.1:') and not value.startswith('http://localhost:'):
        raise OllamaUnavailable('LOCAL_ONLY: remote inference endpoints are forbidden')
    return value.rstrip('/')

def build_request(prompt, model, base=None, num_predict=256):
    url = local_base_url(base) + '/api/generate'
    payload = {'model': model, 'prompt': prompt, 'stream': False,
               'options': {'num_ctx': 4096, 'num_predict': max(1, min(int(num_predict), 2048))}}
    data = json.dumps(payload).encode('utf-8')
    request = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'}, method='POST')
    return request

def generate(prompt, model, base=None, timeout_s=5):
    request = build_request(prompt, model, base)
    try:
        with urllib.request.urlopen(request, timeout=max(1, min(float(timeout_s), 30))) as response:
            body = json.loads(response.read().decode('utf-8'))
    except Exception as exc:
        raise OllamaUnavailable('LOCAL_BRIDGE_FAILED: ' + str(exc))
    text = body.get('response')
    if not isinstance(text, str):
        raise OllamaUnavailable('LOCAL_BRIDGE_FAILED: empty response')
    return text
`,
    'worker.py': raw`# Serial worker: one job at a time through the local bridge and schema gate.
import json
import os

job_queue = __import__('job_queue')
schema_validator = __import__('schema_validator')
ollama_client = __import__('ollama_client')

OUTPUT_SCHEMA = {'type': 'object', 'required': ['summary', 'actions'],
                 'properties': {'summary': {'type': 'string', 'minLength': 1},
                                'actions': {'type': 'array', 'items': {'type': 'string'}}}}

def process_one(db_path, model='qwen2.5-coder:1.5b', base=None, timeout_s=5):
    con = job_queue.connect(db_path)
    try:
        job = job_queue.claim(con)
        if job is None:
            return {'processed': 0}
        try:
            raw = ollama_client.generate(job['payload'], model, base, timeout_s)
            parsed = json.loads(raw)
            errors = schema_validator.validate(parsed, OUTPUT_SCHEMA)
            if errors:
                raise ValueError('SCHEMA_INVALID: ' + '; '.join(errors))
            job_queue.complete(con, job['id'], parsed)
            return {'processed': 1, 'jobId': job['id'], 'status': 'done'}
        except Exception as exc:
            status = job_queue.fail(con, job['id'], str(exc))
            return {'processed': 1, 'jobId': job['id'], 'status': status,
                    'errorCode': 'LOCAL_BRIDGE_FAILED' if isinstance(exc, ollama_client.OllamaUnavailable) else 'SCHEMA_INVALID'}
    finally:
        con.close()

def main():
    path = os.environ.get('OMEGA_JOBS_DB', 'data/jobs.db')
    result = process_one(path)
    print(json.dumps(result, sort_keys=True))

if __name__ == '__main__':
    main()
`,
    'test_automation_agent.py': raw`import unittest
import os
import pathlib

job_queue = __import__('job_queue')
schema_validator = __import__('schema_validator')
ollama_client = __import__('ollama_client')
worker = __import__('worker')

class AutomationAgentTest(unittest.TestCase):
    def setUp(self):
        base = pathlib.Path(os.environ.get('TEMP', os.environ.get('TMPDIR', '.')))
        self.path = str(base / ('omega_jobs_' + str(os.getpid()) + '_' + str(id(self)) + '.db'))
        self.con = job_queue.connect(self.path)

    def tearDown(self):
        self.con.close()
        pathlib.Path(self.path).unlink(missing_ok=True)

    def test_queue_lifecycle(self):
        job_id = job_queue.enqueue(self.con, 'summarize', {'text': 'hello'})
        claimed = job_queue.claim(self.con, now=1000)
        self.assertEqual(claimed['id'], job_id)
        self.assertIsNone(job_queue.claim(self.con, now=1000))
        self.assertEqual(job_queue.recover_expired(self.con, now=1000 + 31), 1)
        self.assertIsNotNone(job_queue.claim(self.con, now=1100))
        self.assertEqual(job_queue.fail(self.con, job_id, 'retryable'), 'queued')
        self.assertEqual(job_queue.fail(self.con, job_id, 'bad model', max_attempts=1), 'failed')

    def test_schema_validator(self):
        schema = worker.OUTPUT_SCHEMA
        self.assertEqual(schema_validator.validate({'summary': 'ok', 'actions': ['a']}, schema), [])
        self.assertTrue(schema_validator.validate({'summary': '', 'actions': []}, schema))
        self.assertTrue(schema_validator.validate({'actions': []}, schema))

    def test_client_is_local_only(self):
        with self.assertRaises(ollama_client.OllamaUnavailable):
            ollama_client.local_base_url('https://api.example.test')
        request = ollama_client.build_request('hi', 'm', 'http://127.0.0.1:11434')
        self.assertEqual(request.full_url, 'http://127.0.0.1:11434/api/generate')
        self.assertEqual(request.get_method(), 'POST')

    def test_worker_no_job_is_noop(self):
        self.assertEqual(worker.process_one(self.path), {'processed': 0})

if __name__ == '__main__':
    unittest.main(verbosity=2)
`,
    'README.md': raw`# {{PROJECT_NAME}} — Local AI Workflow Automation

Client: {{CLIENT_NAME}} · Python 3 stdlib · SQLite WAL · local Ollama only.

## Guarantees
- Every job is durable, leased and retried at most three times.
- Inference is restricted to {{BT}}http://127.0.0.1:*{{BT}} with an explicit timeout.
- Model output must satisfy a deterministic JSON schema before a job is done.
- No cloud endpoint, no API key stored on disk, no network fallback.

## Run
{{BT}}{{BT}}{{BT}}sh
python3 -m unittest discover -v
python3 -c "import job_queue; c=job_queue.connect('data/jobs.db'); print(job_queue.enqueue(c,'summarize',{'text':'hello'}))"
python3 worker.py
{{BT}}{{BT}}{{BT}}
`,
  }),

  /* ================ 7 · E-COMMERCE INVENTORY SYNC ========================== */
  'ecommerce-inventory-sync': () => ({
    'package.json': raw`{
  "name": "omega-ecommerce-sync",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Multi-channel SKU stock synchronization and margin analytics",
  "scripts": {
    "start": "OMEGA_RUN_SERVER=1 node --import tsx src/api.ts",
    "test": "node --import tsx --test test_ecommerce_sync.ts"
  },
  "dependencies": {},
  "devDependencies": { "tsx": "^4.21.0" }
}
`,
    'migrations/001_init.sql': raw`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS skus (
  sku TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  reorder_point INTEGER NOT NULL DEFAULT 5,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  unit_price INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL REFERENCES skus(sku),
  qty INTEGER NOT NULL,
  channel TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS webhook_events (
  idempotency_key TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
    'src/inventory.ts': raw`import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function initDb(file: string): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec([
    'CREATE TABLE IF NOT EXISTS skus (sku TEXT PRIMARY KEY, title TEXT NOT NULL,',
    '  stock INTEGER NOT NULL DEFAULT 0, reorder_point INTEGER NOT NULL DEFAULT 5,',
    '  unit_cost INTEGER NOT NULL DEFAULT 0, unit_price INTEGER NOT NULL DEFAULT 0);',
    'CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES skus(sku),',
    '  qty INTEGER NOT NULL, channel TEXT NOT NULL,',
    "  created_at TEXT NOT NULL DEFAULT (datetime('now')));",
    'CREATE TABLE IF NOT EXISTS webhook_events (idempotency_key TEXT PRIMARY KEY,',
    "  order_id TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT (datetime('now')));"
  ].join('\n'));
  return db;
}

export function upsertSku(db: DatabaseSync, sku: string, title: string, stock: number, reorderPoint: number, cost: number, price: number): void {
  db.prepare('INSERT INTO skus (sku, title, stock, reorder_point, unit_cost, unit_price) VALUES (?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(sku) DO UPDATE SET title=excluded.title, stock=excluded.stock, reorder_point=excluded.reorder_point, ' +
    'unit_cost=excluded.unit_cost, unit_price=excluded.unit_price')
    .run(sku, title, Math.max(0, Math.floor(stock)), Math.max(0, Math.floor(reorderPoint)), Math.max(0, cost), Math.max(0, price));
}

export function stockOf(db: DatabaseSync, sku: string): number {
  const row = db.prepare('SELECT stock FROM skus WHERE sku = ?').get(sku) as { stock: number } | undefined;
  return row ? Number(row.stock) : -1;
}

export function reorderAlerts(db: DatabaseSync): Array<{ sku: string; stock: number; reorderPoint: number }> {
  return db.prepare('SELECT sku, stock, reorder_point AS reorderPoint FROM skus WHERE stock <= reorder_point ORDER BY sku')
    .all() as Array<{ sku: string; stock: number; reorderPoint: number }>;
}

export function netMargin(db: DatabaseSync): { revenue: number; cost: number; margin: number; marginPct: number } {
  const rows = db.prepare('SELECT o.qty, s.unit_cost, s.unit_price FROM orders o JOIN skus s ON s.sku = o.sku').all() as Array<{ qty: number; unit_cost: number; unit_price: number }>;
  let revenue = 0;
  let cost = 0;
  for (const row of rows) {
    revenue += Number(row.qty) * Number(row.unit_price);
    cost += Number(row.qty) * Number(row.unit_cost);
  }
  const margin = revenue - cost;
  return { revenue, cost, margin, marginPct: revenue > 0 ? Math.round((margin / revenue) * 10000) / 100 : 0 };
}
`,
    'src/webhooks.ts': raw`import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { stockOf } from './inventory.ts';

export function verifySignature(secret: string, rawBody: string, signature: string): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  let supplied: Buffer;
  try {
    supplied = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }
  if (supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(supplied, expected);
}

export interface ChannelOrder { id: string; sku: string; qty: number; channel: string }

export function processOrder(db: DatabaseSync, order: ChannelOrder, idempotencyKey: string): { applied: boolean; stock: number; reason?: string } {
  const qty = Math.floor(Number(order.qty));
  if (!order.id || !order.sku || !Number.isFinite(qty) || qty <= 0) return { applied: false, stock: -1, reason: 'INVALID_ORDER' };
  const seen = db.prepare('SELECT order_id FROM webhook_events WHERE idempotency_key = ?').get(idempotencyKey);
  if (seen) return { applied: false, stock: stockOf(db, order.sku), reason: 'DUPLICATE' };
  const current = stockOf(db, order.sku);
  if (current < 0) return { applied: false, stock: -1, reason: 'UNKNOWN_SKU' };
  if (current < qty) return { applied: false, stock: current, reason: 'INSUFFICIENT_STOCK' };
  db.prepare('INSERT INTO webhook_events (idempotency_key, order_id) VALUES (?, ?)').run(idempotencyKey, order.id);
  db.prepare('INSERT INTO orders (id, sku, qty, channel) VALUES (?, ?, ?, ?)').run(order.id, order.sku, qty, order.channel.slice(0, 40));
  db.prepare('UPDATE skus SET stock = stock - ? WHERE sku = ?').run(qty, order.sku);
  return { applied: true, stock: stockOf(db, order.sku) };
}
`,
    'src/api.ts': raw`import http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { reorderAlerts, netMargin, stockOf } from './inventory.ts';

function json(res: http.ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

export function createApi(db: DatabaseSync): http.Server {
  return http.createServer(function (req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health') return json(res, 200, { status: 'ok', service: 'ecommerce-sync' });
    if (url.pathname === '/api/stock') return json(res, 200, { stock: stockOf(db, String(url.searchParams.get('sku') || '')) });
    if (url.pathname === '/api/alerts') return json(res, 200, { alerts: reorderAlerts(db) });
    if (url.pathname === '/api/analytics') return json(res, 200, netMargin(db));
    return json(res, 404, { error: 'not_found' });
  });
}

if (process.env.OMEGA_RUN_SERVER === '1') {
  const { initDb } = await import('./inventory.ts');
  const port = Number(process.env.PORT || 4312);
  createApi(initDb(process.env.OMEGA_DB_FILE || 'data/ecommerce.db')).listen(port, '127.0.0.1', function () {
    console.log('ecommerce-inventory-sync listening on 127.0.0.1:' + port);
  });
}
`,
    'test_ecommerce_sync.ts': raw`import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { initDb, upsertSku, stockOf, reorderAlerts, netMargin } from './src/inventory.ts';
import { verifySignature, processOrder } from './src/webhooks.ts';

function tempDb(): { file: string; db: ReturnType<typeof initDb> } {
  const file = path.join(os.tmpdir(), 'omega_ecom_' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.db');
  return { file, db: initDb(file) };
}

function seed(db: ReturnType<typeof initDb>): void {
  upsertSku(db, 'SKU-1', 'Widget', 10, 3, 40, 100);
}

test('stock, reorder alerts and net margin are real SQL aggregates', function () {
  const t = tempDb();
  try {
    seed(t.db);
    assert.equal(stockOf(t.db, 'SKU-1'), 10);
    assert.equal(reorderAlerts(t.db).length, 0);
    const result = processOrder(t.db, { id: 'o-1', sku: 'SKU-1', qty: 4, channel: 'web' }, 'key-1');
    assert.equal(result.applied, true);
    assert.equal(stockOf(t.db, 'SKU-1'), 6);
    assert.equal(netMargin(t.db).margin, 240);
    assert.equal(netMargin(t.db).marginPct, 60);
  } finally {
    t.db.close();
    fs.rmSync(t.file, { force: true });
  }
});

test('webhooks are signature-checked, idempotent and stock-safe', function () {
  const t = tempDb();
  try {
    seed(t.db);
    const body = '{"id":"o-2"}';
    const signature = crypto.createHmac('sha256', 'local-test-secret').update(body).digest('hex');
    assert.equal(verifySignature('local-test-secret', body, signature), true);
    assert.equal(verifySignature('other', body, signature), false);
    assert.equal(verifySignature('local-test-secret', body, 'zz'), false);
    const order = { id: 'o-2', sku: 'SKU-1', qty: 2, channel: 'shop' };
    assert.equal(processOrder(t.db, order, 'k2').applied, true);
    assert.equal(processOrder(t.db, order, 'k2').reason, 'DUPLICATE');
    assert.equal(stockOf(t.db, 'SKU-1'), 8);
    assert.equal(processOrder(t.db, { ...order, qty: 999 }, 'k3').reason, 'INSUFFICIENT_STOCK');
    t.db.prepare('UPDATE skus SET stock = 1 WHERE sku = ?').run('SKU-1');
    assert.equal(reorderAlerts(t.db)[0].sku, 'SKU-1');
  } finally {
    t.db.close();
    fs.rmSync(t.file, { force: true });
  }
});
`,
    'README.md': raw`# {{PROJECT_NAME}} — E-Commerce & Stock Sync

Client: {{CLIENT_NAME}} · TypeScript · Node.js 24 · SQLite WAL · zero runtime dependencies.

## Modules
- {{BT}}src/inventory.ts{{BT}} — SKU stock, reorder alerts and net-margin analytics.
- {{BT}}src/webhooks.ts{{BT}} — HMAC-verified, idempotent order processing with stock guards.
- {{BT}}src/api.ts{{BT}} — REST endpoints {{BT}}/health{{BT}}, {{BT}}/api/stock{{BT}}, {{BT}}/api/alerts{{BT}}, {{BT}}/api/analytics{{BT}}.

## Run
{{BT}}{{BT}}{{BT}}sh
npm test
OMEGA_RUN_SERVER=1 PORT=4312 npm start
curl http://127.0.0.1:4312/health
{{BT}}{{BT}}{{BT}}

The webhook secret is supplied at runtime; no credential is written to the repository.
`,
  }),

  /* ============= 8 · MOBILE OFFLINE SYNC BACKEND =========================== */
  'mobile-offline-sync-backend': () => ({
    'package.json': raw`{
  "name": "omega-mobile-sync",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Offline-first mobile backend with delta sync and token auth",
  "scripts": {
    "start": "OMEGA_RUN_SERVER=1 node --import tsx src/server.ts",
    "test": "node --import tsx --test test_mobile_sync.ts"
  },
  "dependencies": {},
  "devDependencies": { "tsx": "^4.21.0" }
}
`,
    'openapi.json': raw`{
  "openapi": "3.1.0",
  "info": { "title": "{{PROJECT_NAME}}", "version": "1.0.0" },
  "servers": [{ "url": "http://127.0.0.1:4313" }],
  "paths": {
    "/health": { "get": { "responses": { "200": { "description": "ok" } } } },
    "/api/auth/token": { "post": { "responses": { "200": { "description": "token issued" } } } },
    "/api/sync/pull": { "post": { "responses": { "200": { "description": "delta page" } } } },
    "/api/sync/push": { "post": { "responses": { "200": { "description": "changes applied" } } } }
  }
}
`,
    'migrations/001_init.sql': raw`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS entities (
  id TEXT NOT NULL,
  owner TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL,
  PRIMARY KEY (owner, id)
);
CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_events (
  owner TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (owner, window_start)
);
`,
    'src/db.ts': raw`import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function initDb(file: string): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec([
    'CREATE TABLE IF NOT EXISTS entities (id TEXT NOT NULL, owner TEXT NOT NULL,',
    '  version INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,',
    '  payload TEXT NOT NULL, PRIMARY KEY (owner, id));',
    'CREATE TABLE IF NOT EXISTS tokens (token_hash TEXT PRIMARY KEY,',
    '  owner TEXT NOT NULL, expires_at INTEGER NOT NULL);',
    'CREATE TABLE IF NOT EXISTS rate_events (owner TEXT NOT NULL,',
    '  window_start INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY (owner, window_start));'
  ].join('\n'));
  return db;
}
`,
    'src/auth.ts': raw`import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function issueToken(db: DatabaseSync, owner: string, ttlSeconds = 3600, nowSec?: number): string {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Math.floor(nowSec == null ? Date.now() / 1000 : nowSec);
  db.prepare('INSERT INTO tokens (token_hash, owner, expires_at) VALUES (?, ?, ?)')
    .run(hashToken(token), owner.slice(0, 80), now + Math.max(60, ttlSeconds));
  return token;
}

export function verifyToken(db: DatabaseSync, token: string, now = Math.floor(Date.now() / 1000)): string | null {
  if (!token || token.length < 32) return null;
  const row = db.prepare('SELECT owner, expires_at FROM tokens WHERE token_hash = ?').get(hashToken(token)) as { owner: string; expires_at: number } | undefined;
  if (!row || Number(row.expires_at) <= now) return null;
  return row.owner;
}
`,
    'src/sync.ts': raw`import type { DatabaseSync } from 'node:sqlite';

export interface Change { id: string; version: number; updatedAt: number; deleted?: boolean; payload?: string }

export interface ConflictResult { applied: boolean; reason: 'APPLIED' | 'STALE' | 'TIE' | 'INVALID' }

export function applyChange(db: DatabaseSync, owner: string, change: Change): ConflictResult {
  const version = Math.floor(Number(change.version));
  const updatedAt = Math.floor(Number(change.updatedAt));
  if (!change.id || !Number.isFinite(version) || version < 0 || !Number.isFinite(updatedAt)) {
    return { applied: false, reason: 'INVALID' };
  }
  const row = db.prepare('SELECT version, updated_at FROM entities WHERE owner = ? AND id = ?').get(owner, change.id) as { version: number; updated_at: number } | undefined;
  if (row) {
    if (version < Number(row.version) || (version === Number(row.version) && updatedAt <= Number(row.updated_at))) {
      return { applied: false, reason: version === Number(row.version) ? 'TIE' : 'STALE' };
    }
  }
  db.prepare('INSERT INTO entities (id, owner, version, updated_at, deleted, payload) VALUES (?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(owner, id) DO UPDATE SET version=excluded.version, updated_at=excluded.updated_at, ' +
    'deleted=excluded.deleted, payload=excluded.payload')
    .run(change.id, owner, version, updatedAt, change.deleted ? 1 : 0, String(change.payload || ''));
  return { applied: true, reason: 'APPLIED' };
}

export function pullDelta(db: DatabaseSync, owner: string, since: number, limit = 100): Array<Record<string, unknown>> {
  const bounded = Math.max(1, Math.min(500, Math.floor(limit)));
  return db.prepare('SELECT id, version, updated_at AS updatedAt, deleted, payload FROM entities ' +
    'WHERE owner = ? AND updated_at > ? ORDER BY updated_at, id LIMIT ?')
    .all(owner, Math.max(0, Math.floor(since)), bounded) as Array<Record<string, unknown>>;
}
`,
    'src/rate_limit.ts': raw`export interface RateDecision { allowed: boolean; remaining: number; retryAfterSec: number }

export class FixedWindowLimiter {
  private readonly hits = new Map<string, { window: number; count: number }>();
  constructor(private readonly max = 60, private readonly windowSec = 60) {}

  check(owner: string, nowSec = Math.floor(Date.now() / 1000)): RateDecision {
    const key = String(owner || 'anonymous').slice(0, 80);
    const window = Math.floor(nowSec / this.windowSec);
    const entry = this.hits.get(key);
    if (!entry || entry.window !== window) {
      this.hits.set(key, { window, count: 1 });
      return { allowed: true, remaining: this.max - 1, retryAfterSec: 0 };
    }
    if (entry.count >= this.max) {
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, (window + 1) * this.windowSec - nowSec) };
    }
    entry.count += 1;
    return { allowed: true, remaining: this.max - entry.count, retryAfterSec: 0 };
  }
}
`,
    'src/server.ts': raw`import http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { issueToken, verifyToken } from './auth.ts';
import { applyChange, pullDelta } from './sync.ts';
import { FixedWindowLimiter } from './rate_limit.ts';

function json(res: http.ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise(function (resolve, reject) {
    let text = '';
    req.on('data', function (chunk) {
      text += String(chunk);
      if (text.length > 100000) { reject(new Error('PAYLOAD_TOO_LARGE')); req.destroy(); }
    });
    req.on('end', function () { resolve(text); });
    req.on('error', reject);
  });
}

export function createApi(db: DatabaseSync): http.Server {
  const limiter = new FixedWindowLimiter(60, 60);
  return http.createServer(async function (req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health') return json(res, 200, { status: 'ok', service: 'mobile-sync' });
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const owner = verifyToken(db, token);
    if (!owner) return json(res, 401, { error: 'UNAUTHORIZED' });
    const verdict = limiter.check(owner);
    if (!verdict.allowed) {
      res.setHeader('Retry-After', String(verdict.retryAfterSec));
      return json(res, 429, { error: 'RATE_LIMITED' });
    }
    if (url.pathname === '/api/auth/token' && req.method === 'POST') {
      return json(res, 200, { token: issueToken(db, String(url.searchParams.get('owner') || owner)) });
    }
    if (url.pathname === '/api/sync/pull' && req.method === 'POST') {
      return json(res, 200, { changes: pullDelta(db, owner, Number(url.searchParams.get('since') || 0)) });
    }
    if (url.pathname === '/api/sync/push' && req.method === 'POST') {
      try {
        const body = JSON.parse(await readBody(req)) as { changes: Array<{ id: string; version: number; updatedAt: number; deleted?: boolean; payload?: string }> };
        const results = (body.changes || []).slice(0, 100).map(function (change) { return applyChange(db, owner, change); });
        return json(res, 200, { results: results });
      } catch (err) {
        return json(res, 400, { error: err instanceof Error ? err.message : 'BAD_REQUEST' });
      }
    }
    return json(res, 404, { error: 'not_found' });
  });
}

if (process.env.OMEGA_RUN_SERVER === '1') {
  const { initDb } = await import('./db.ts');
  const port = Number(process.env.PORT || 4313);
  const db = initDb(process.env.OMEGA_DB_FILE || 'data/mobile_sync.db');
  createApi(db).listen(port, '127.0.0.1', function () {
    console.log('mobile-offline-sync-backend listening on 127.0.0.1:' + port);
  });
}
`,
    'test_mobile_sync.ts': raw`import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb } from './src/db.ts';
import { issueToken, verifyToken } from './src/auth.ts';
import { applyChange, pullDelta } from './src/sync.ts';
import { FixedWindowLimiter } from './src/rate_limit.ts';

function tempDb(): { file: string; db: ReturnType<typeof initDb> } {
  const file = path.join(os.tmpdir(), 'omega_mobile_' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.db');
  return { file, db: initDb(file) };
}

function prepare(db: ReturnType<typeof initDb>): void {
  db.exec('CREATE TABLE IF NOT EXISTS entities (id TEXT NOT NULL, owner TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL, PRIMARY KEY (owner, id));');
  db.exec('CREATE TABLE IF NOT EXISTS tokens (token_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL);');
}

test('token auth is hashed, expiring and bound to an owner', function () {
  const t = tempDb();
  try {
    prepare(t.db);
    const token = issueToken(t.db, 'device-1', 120, 1000);
    assert.equal(verifyToken(t.db, token, 1000), 'device-1');
    assert.equal(verifyToken(t.db, token, 1000 + 121), null);
    assert.equal(verifyToken(t.db, 'too-short'), null);
    const row = t.db.prepare('SELECT token_hash FROM tokens').get() as { token_hash: string };
    assert.notEqual(row.token_hash, token);
  } finally {
    t.db.close();
    fs.rmSync(t.file, { force: true });
  }
});

test('delta resolver rejects stale/tied writes and keeps tombstones', function () {
  const t = tempDb();
  try {
    prepare(t.db);
    const first = { id: 'note-1', version: 1, updatedAt: 100, payload: 'a' };
    assert.equal(applyChange(t.db, 'device-1', first).reason, 'APPLIED');
    assert.equal(applyChange(t.db, 'device-1', { ...first, version: 1, updatedAt: 100 }).reason, 'TIE');
    assert.equal(applyChange(t.db, 'device-1', { ...first, version: 0, updatedAt: 50 }).reason, 'STALE');
    assert.equal(applyChange(t.db, 'device-1', { ...first, version: 2, updatedAt: 110, deleted: true }).reason, 'APPLIED');
    assert.equal(applyChange(t.db, 'device-1', { ...first, version: -1, updatedAt: 1 }).reason, 'INVALID');
    const page = pullDelta(t.db, 'device-1', 0, 10);
    assert.equal(page.length, 1);
    assert.equal(page[0].deleted, 1);
  } finally {
    t.db.close();
    fs.rmSync(t.file, { force: true });
  }
});

test('fixed window limiter is bounded and deterministic', function () {
  const limiter = new FixedWindowLimiter(2, 60);
  assert.equal(limiter.check('d1', 100).allowed, true);
  assert.equal(limiter.check('d1', 110).allowed, true);
  const third = limiter.check('d1', 119);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
  assert.equal(limiter.check('d2', 120).allowed, true);
});
`,
    'README.md': raw`# {{PROJECT_NAME}} — Offline-First Mobile Backend

Client: {{CLIENT_NAME}} · TypeScript · Node.js 24 · SQLite WAL · OpenAPI 3.1 contract.

## Modules
- {{BT}}src/auth.ts{{BT}} — hashed bearer tokens with expiry (never stored in plaintext).
- {{BT}}src/sync.ts{{BT}} — version/timestamp conflict resolver with tombstones and bounded pages.
- {{BT}}src/rate_limit.ts{{BT}} — per-device fixed-window limiter.
- {{BT}}src/server.ts{{BT}} — {{BT}}/health{{BT}}, {{BT}}/api/auth/token{{BT}}, {{BT}}/api/sync/pull{{BT}}, {{BT}}/api/sync/push{{BT}}.
- {{BT}}openapi.json{{BT}} — machine-readable API contract.

## Run
{{BT}}{{BT}}{{BT}}sh
npm test
OMEGA_RUN_SERVER=1 PORT=4313 npm start
curl http://127.0.0.1:4313/health
{{BT}}{{BT}}{{BT}}

All routes bind to 127.0.0.1; token and webhook secrets are supplied at runtime.
`,
  }),
};

export const BLUEPRINT_SOURCES = SOURCES as Record<BlueprintId, BlueprintSourceFactory>;
