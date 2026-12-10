import assert from 'node:assert/strict';
import test from 'node:test';
import { contractWithJiraLinks, jiraIssueUrl } from '../src/jira-links.js';

test('uses the Jira site or custom domain for issue links', () => {
  assert.equal(jiraIssueUrl('https://team.atlassian.net', 'EVO-2'), 'https://team.atlassian.net/browse/EVO-2');
  assert.equal(jiraIssueUrl('https://work.example.com/', 'EVO-2'), 'https://work.example.com/browse/EVO-2');
  for (const host of [undefined, 'https://api.atlassian.com', 'http://team.atlassian.net', 'https://user@work.example.com']) {
    assert.throws(() => jiraIssueUrl(host, 'EVO-2'), /HTTPS site URL/);
  }
});

test('renders saved gateway links on the current Jira site without rewriting the stored contract', () => {
  const saved = {
    version: 'original', issue_url: 'https://api.atlassian.com/browse/EVO-2',
    backlog_issue_url: 'https://api.atlassian.com/browse/EVO-3',
    criteria: [
      { source_url: 'https://api.atlassian.com/browse/EVO-3' },
      { source_url: 'https://team.atlassian.net/browse/EVO-4' },
    ],
  };
  const current = 'https://work.example.com/browse/EVO-2';
  assert.deepEqual(contractWithJiraLinks(saved, current), {
    version: 'original', issue_url: current, backlog_issue_url: 'https://work.example.com/browse/EVO-3',
    criteria: [{ source_url: 'https://work.example.com/browse/EVO-3' }, saved.criteria[1]],
  });
  assert.equal(saved.issue_url, 'https://api.atlassian.com/browse/EVO-2');
  assert.equal(contractWithJiraLinks(null, current), null);
});
