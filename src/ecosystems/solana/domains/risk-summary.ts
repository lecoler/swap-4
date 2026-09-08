import type { SolanaRiskSourceReport, SolanaRiskSummary, SolanaRiskComparison } from './risk';

export function summarizeSolanaRiskSource(report: SolanaRiskSourceReport): SolanaRiskSummary {
  if (report.status === 'error') return { level: 'unknown', label: 'Unknown' };
  if (report.rugged) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'danger')) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'warn')) return { level: 'medium', label: 'Medium risk' };
  if (report.scoreNormalised !== undefined) {
    if (report.scoreNormalised >= 70) return { level: 'high', label: 'High risk' };
    if (report.scoreNormalised >= 40) return { level: 'medium', label: 'Medium risk' };
  }
  return { level: 'low', label: 'Low risk' };
}

export function summarizeSolanaRiskComparison(comparison: SolanaRiskComparison): SolanaRiskSummary {
  const levels = comparison.reports.map((report) => summarizeSolanaRiskSource(report).level);
  if (levels.includes('high')) return { level: 'high', label: 'High risk' };
  if (levels.includes('medium')) return { level: 'medium', label: 'Medium risk' };
  if (levels.includes('low')) return { level: 'low', label: 'Low risk' };
  return { level: 'unknown', label: 'Unknown' };
}
