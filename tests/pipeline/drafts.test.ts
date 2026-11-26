import { afterEach, describe, expect, it } from 'vitest';
import {
  approveDraft,
  createDraft,
  DraftNotFoundError,
  editDraftContent,
  getDraft,
  listDrafts,
  regenerateDraftContent,
  rejectDraft,
  StatusTransitionError,
} from '../../src/pipeline/drafts.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';

let db: Db;
let roleId: number;
let companyId: number;

afterEach(() => {
  db?.close();
});

function setupDbWithOneRole(): void {
  db = openDb(':memory:');
  const role: VerifiedRole = {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    date_posted: '2026-11-01',
    source_url: 'https://acme-fintech.example.com/careers',
    domain: 'acme-fintech.example.com',
    verified: true,
    manualApply: false,
  };
  const [stored] = storeRoles(db, [role]);
  roleId = stored!.id;
  companyId = stored!.companyId;
}

function draftInput(overrides: Partial<{ subject: string; body: string }> = {}) {
  return {
    companyId,
    roleId,
    subject: overrides.subject ?? 'Fintech Backend Intern at Acme Fintech',
    body:
      overrides.body ??
      'Line one about Acme Fintech.\nLine two.\nLine three.\nLine four.\nLine five.',
  };
}

describe('drafts store', () => {
  it('creates a draft with status "draft" and joined company/role info', () => {
    setupDbWithOneRole();
    const created = createDraft(db, draftInput());

    expect(created.status).toBe('draft');
    expect(created.companyName).toBe('Acme Fintech');
    expect(created.roleTitle).toBe('Fintech Backend Intern');
    expect(created.sourceUrl).toBe('https://acme-fintech.example.com/careers');
    expect(created.applyUrl).toBe('https://acme-fintech.example.com/apply/1');
  });

  it('lists drafts newest first', () => {
    setupDbWithOneRole();
    const first = createDraft(db, draftInput({ subject: 'First' }));
    const second = createDraft(db, draftInput({ subject: 'Second' }));

    const listed = listDrafts(db);
    expect(listed.map((d) => d.id)).toEqual([second.id, first.id]);
  });

  it('throws DraftNotFoundError for a missing id', () => {
    setupDbWithOneRole();
    expect(() => approveDraft(db, 999)).toThrow(DraftNotFoundError);
  });

  describe('status transitions', () => {
    it('allows draft -> approved', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const approved = approveDraft(db, created.id);
      expect(approved.status).toBe('approved');
    });

    it('allows draft -> rejected', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const rejected = rejectDraft(db, created.id);
      expect(rejected.status).toBe('rejected');
    });

    it('does not allow approving an already-approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() => approveDraft(db, created.id)).toThrow(StatusTransitionError);
    });

    it('does not allow rejecting an approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() => rejectDraft(db, created.id)).toThrow(StatusTransitionError);
    });

    it('allows editing only while still "draft"', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const edited = editDraftContent(db, created.id, {
        subject: 'New subject',
        body: created.body,
      });
      expect(edited.subject).toBe('New subject');

      approveDraft(db, created.id);
      expect(() => editDraftContent(db, created.id, { subject: 'x', body: 'y' })).toThrow(
        StatusTransitionError,
      );
    });

    it('allows regenerating from "draft" or "rejected", resetting status to "draft"', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      rejectDraft(db, created.id);

      const regenerated = regenerateDraftContent(db, created.id, {
        subject: 'Regenerated subject',
        body: 'Regenerated body line one.\nLine two.\nLine three.\nLine four.\nLine five.',
      });
      expect(regenerated.status).toBe('draft');
      expect(regenerated.subject).toBe('Regenerated subject');
    });

    it('does not allow regenerating an approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() =>
        regenerateDraftContent(db, created.id, { subject: 'x', body: 'y\nz\na\nb\nc' }),
      ).toThrow(StatusTransitionError);
    });

    it('has no code path to "sent" anywhere in Phase 2', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);

      // Every exposed mutation on an approved draft must refuse — there is
      // no function in this module that ever writes status = 'sent'.
      expect(() => rejectDraft(db, created.id)).toThrow(StatusTransitionError);
      expect(() => editDraftContent(db, created.id, { subject: 'x', body: 'y' })).toThrow(
        StatusTransitionError,
      );
      expect(() =>
        regenerateDraftContent(db, created.id, { subject: 'x', body: 'y\nz\na\nb\nc' }),
      ).toThrow(StatusTransitionError);

      expect(getDraft(db, created.id)?.status).toBe('approved');
    });
  });
});
