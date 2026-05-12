import { z } from 'zod';
import type { ZodRawShape } from 'zod';
import { api, getOrigin } from './api.js';

// ── Tool definitions & handlers ──────────────────────────────────────────

export interface ToolDef {
  name: string;
  description: string;
  schema: ZodRawShape;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

// Paths are appended to COHERENCE_API_URL. The default URL already includes
// the /v1 prefix, so paths here are relative to that surface.
const PREFIX = '';

// ── Modules ──────────────────────────────────────────────────────────────

const listModules: ToolDef = {
  name: 'list_modules',
  description:
    'List all CRM modules (e.g. Contacts, Deals, Companies) in the workspace. Returns module names, slugs, and IDs.',
  schema: {},
  handler: async () => api('GET', `${PREFIX}/modules`),
};

const listModuleFields: ToolDef = {
  name: 'list_module_fields',
  description:
    'List all fields defined on a module. Useful for understanding what data a module stores before creating/updating records.',
  schema: {
    moduleSlug: z.string().describe("Module slug (e.g. 'contacts')"),
  },
  handler: async (args) => {
    const { moduleSlug } = args as { moduleSlug: string };
    return api('GET', `${PREFIX}/modules/${moduleSlug}/fields`);
  },
};

// ── Records ──────────────────────────────────────────────────────────────

const listRecords: ToolDef = {
  name: 'list_records',
  description:
    "List records in a module. Use the module slug (e.g. 'contacts', 'deals'). Supports pagination and search.",
  schema: {
    moduleSlug: z.string().describe("Module slug (e.g. 'contacts')"),
    page: z.number().default(1).describe('Page number (1-indexed)'),
    pageSize: z.number().default(25).describe('Records per page'),
    search: z.string().optional().describe('Search query to filter records'),
    sortField: z.string().optional().describe('Field to sort by'),
    sortDirection: z.enum(['asc', 'desc']).optional().describe('Sort direction'),
  },
  handler: async (args) => {
    const { moduleSlug, ...query } = args as {
      moduleSlug: string;
      page?: number;
      pageSize?: number;
      search?: string;
      sortField?: string;
      sortDirection?: string;
    };
    return api('GET', `${PREFIX}/modules/${moduleSlug}/records`, undefined, query);
  },
};

const getRecord: ToolDef = {
  name: 'get_record',
  description: 'Get a single record by ID from a module.',
  schema: {
    moduleSlug: z.string().describe('Module slug'),
    recordId: z.string().describe('Record UUID'),
  },
  handler: async (args) => {
    const { moduleSlug, recordId } = args as { moduleSlug: string; recordId: string };
    return api('GET', `${PREFIX}/modules/${moduleSlug}/records/${recordId}`);
  },
};

const createRecord: ToolDef = {
  name: 'create_record',
  description:
    'Create a new record in a module. Provide displayName and a fields object with field values keyed by field ID or label.',
  schema: {
    moduleSlug: z.string().describe('Module slug'),
    displayName: z.string().describe('Display name for the record'),
    fields: z.record(z.string(), z.unknown()).optional().describe('Field values keyed by field ID'),
    ownerUserId: z.string().optional().describe('Owner user ID (optional)'),
  },
  handler: async (args) => {
    const { moduleSlug, ...body } = args as {
      moduleSlug: string;
      displayName: string;
      fields?: Record<string, unknown>;
      ownerUserId?: string;
    };
    return api('POST', `${PREFIX}/modules/${moduleSlug}/records`, body);
  },
};

const updateRecord: ToolDef = {
  name: 'update_record',
  description: "Update an existing record's fields or display name.",
  schema: {
    moduleSlug: z.string().describe('Module slug'),
    recordId: z.string().describe('Record UUID'),
    displayName: z.string().optional().describe('New display name'),
    fields: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('Field values to update, keyed by field ID'),
  },
  handler: async (args) => {
    const { moduleSlug, recordId, ...body } = args as {
      moduleSlug: string;
      recordId: string;
      displayName?: string;
      fields?: Record<string, unknown>;
    };
    return api('PATCH', `${PREFIX}/modules/${moduleSlug}/records/${recordId}`, body);
  },
};

const deleteRecord: ToolDef = {
  name: 'delete_record',
  description: 'Soft-delete a record (moves to trash). Can be restored later.',
  schema: {
    moduleSlug: z.string().describe('Module slug'),
    recordId: z.string().describe('Record UUID'),
  },
  handler: async (args) => {
    const { moduleSlug, recordId } = args as { moduleSlug: string; recordId: string };
    return api('DELETE', `${PREFIX}/modules/${moduleSlug}/records/${recordId}`);
  },
};

// ── Agents (chat) ─────────────────────────────────────────────────────────
// The headline integration. Calls the Coherence agent (Nash by default),
// which has its own toolset — send email, create reminder, post to social,
// create landing pages, draft documents, manage approvals, etc. The MCP
// client (Claude / Cursor / Cline) sends the user's request as a single
// message; the agent does the multi-step work and returns its reply.

const chatWithAgent: ToolDef = {
  name: 'chat_with_agent',
  description:
    "Send a message to a Coherence agent (Nash by default) and get its response. The agent has access to its own toolset — sending email, creating reminders, drafting documents, posting to social, creating landing pages, and more — and runs them under your workspace's approval rules. Use this for action-oriented requests that the agent should execute: 'draft a follow-up email to the leads I created yesterday', 'remind me about the Acme renewal next Friday', 'summarize this week's pipeline movement.' For read-only data lookups (list records, get a record, etc.), prefer the dedicated tools; they're faster than going through the agent loop.",
  schema: {
    message: z
      .string()
      .describe('What you want the agent to do, in natural language.'),
    agentId: z
      .string()
      .optional()
      .describe(
        'Optional. UUID of a specific agent to talk to (e.g. a custom agent). When omitted, uses the default Nash agent.'
      ),
  },
  handler: async (args) => {
    const { message, agentId } = args as { message: string; agentId?: string };
    return api('POST', `${PREFIX}/agents/messages`, { message, agentId });
  },
};

// ── Outreach (Blog / Content) ────────────────────────────────────────────
// Outreach lives on the content-service, reached via the existing
// /api/v1/outreach DO ingress rule. We build absolute URLs off the origin
// because the default COHERENCE_API_URL points at /v1, which would not
// match the outreach prefix.

function outreachUrl(path: string): string {
  return `${getOrigin()}/api/v1/outreach${path}`;
}

const listOutreachItems: ToolDef = {
  name: 'list_outreach_items',
  description:
    'List outreach content items (blog articles, LinkedIn posts, emails). Filter by type and status.',
  schema: {
    type: z
      .enum(['blog', 'linkedin', 'email', 'pillar'])
      .optional()
      .describe('Filter by content type'),
    status: z
      .enum(['draft', 'scheduled', 'published', 'archived'])
      .optional()
      .describe('Filter by status'),
    page: z.number().default(1).describe('Page number'),
    pageSize: z.number().default(25).describe('Items per page'),
    search: z.string().optional().describe('Search by title'),
  },
  handler: async (args) => {
    const query = args as {
      type?: string;
      status?: string;
      page?: number;
      pageSize?: number;
      search?: string;
    };
    return api('GET', outreachUrl('/items'), undefined, query);
  },
};

const getOutreachItem: ToolDef = {
  name: 'get_outreach_item',
  description: 'Get a single outreach item by ID, including its full content (MDX).',
  schema: {
    itemId: z.string().describe('Outreach item UUID'),
  },
  handler: async (args) => {
    const { itemId } = args as { itemId: string };
    return api('GET', outreachUrl(`/items/${itemId}`));
  },
};

const createOutreachItem: ToolDef = {
  name: 'create_outreach_item',
  description:
    'Create a new outreach content item (blog article, LinkedIn post, email). Returns the created item ID.',
  schema: {
    type: z
      .enum([
        'blog',
        'linkedin',
        'email',
        'pillar',
        'twitter',
        'bluesky',
        'devto',
        'medium',
        'substack',
      ])
      .describe('Content type'),
    title: z.string().describe('Title of the content item'),
    content: z.string().optional().describe('MDX/markdown content body'),
    status: z
      .enum(['draft', 'review', 'approved', 'scheduled', 'published', 'archived', 'rejected'])
      .default('draft')
      .describe('Initial status (default: draft)'),
    socialConnectionId: z
      .string()
      .optional()
      .describe('SocialConnectionId — which connected social account to post as'),
    scheduledFor: z
      .string()
      .optional()
      .describe("ISO date-time for scheduled publication (e.g. '2026-04-01T14:00:00Z')"),
  },
  handler: async (args) => {
    const { type, title, content, status, socialConnectionId, scheduledFor } = args as {
      type: string;
      title: string;
      content?: string;
      status?: string;
      socialConnectionId?: string;
      scheduledFor?: string;
    };
    return api('POST', outreachUrl('/items'), {
      type,
      title,
      content,
      status,
      socialConnectionId,
      scheduledFor,
    });
  },
};

const updateOutreachBody: ToolDef = {
  name: 'update_outreach_body',
  description:
    'Update the content body of an outreach item (blog article, LinkedIn post, etc). Provide the full MDX content.',
  schema: {
    itemId: z.string().describe('Outreach item UUID'),
    contentMdx: z.string().describe('Full MDX/markdown content for the item'),
  },
  handler: async (args) => {
    const { itemId, contentMdx } = args as { itemId: string; contentMdx: string };
    return api('PATCH', outreachUrl(`/items/${itemId}/body`), { contentMdx });
  },
};

const updateOutreachItem: ToolDef = {
  name: 'update_outreach_item',
  description: 'Update metadata on an outreach item (title, status, etc).',
  schema: {
    itemId: z.string().describe('Outreach item UUID'),
    title: z.string().optional().describe('New title'),
    status: z
      .enum(['draft', 'review', 'approved', 'scheduled', 'published', 'archived', 'rejected'])
      .optional()
      .describe('New status'),
  },
  handler: async (args) => {
    const { itemId, ...body } = args as { itemId: string; title?: string; status?: string };
    return api('PATCH', outreachUrl(`/items/${itemId}`), body);
  },
};

// ── Export ───────────────────────────────────────────────────────────────

export const ALL_TOOLS: ToolDef[] = [
  // Chat — the headline tool. Sends a message to a Coherence agent which
  // has access to its full toolset (email, reminders, calendar, social,
  // landing pages, document drafting, approval flows, etc.).
  chatWithAgent,
  // Records / modules — direct REST, fast path for raw data queries
  listModules,
  listModuleFields,
  listRecords,
  getRecord,
  createRecord,
  updateRecord,
  deleteRecord,
  // Outreach content (blog, social, email) — backed by /api/v1/outreach
  listOutreachItems,
  getOutreachItem,
  createOutreachItem,
  updateOutreachBody,
  updateOutreachItem,
];
