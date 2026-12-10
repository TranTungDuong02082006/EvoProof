export function jiraIssueUrl(baseUrl, key) {
  const site = URL.parse(baseUrl ?? '');
  if (!site || site.protocol !== 'https:' || site.username || site.password || site.hostname === 'api.atlassian.com') {
    throw new TypeError('Jira server info did not supply an HTTPS site URL');
  }
  return new URL(`/browse/${encodeURIComponent(key)}`, site).href;
}

export function contractWithJiraLinks(contract, issueUrl) {
  if (!contract) return null;

  function siteLink(value) {
    const old = URL.parse(value ?? '');
    return old?.hostname === 'api.atlassian.com' && old.pathname.startsWith('/browse/')
      ? new URL(old.pathname, issueUrl).href : value;
  }

  return {
    ...contract,
    issue_url: siteLink(contract.issue_url),
    backlog_issue_url: siteLink(contract.backlog_issue_url),
    criteria: contract.criteria.map(criterion => ({ ...criterion, source_url: siteLink(criterion.source_url) })),
  };
}
