import { useState, useEffect, useMemo } from 'react';
import { logger } from '../core/logging/Logger';
import { BaseLogEvent } from '../core/logging/events';
import { aggregateChatInteractions } from '../core/admin/logAggregator';
import {
  Activity,
  RefreshCw,
  Download,
  Search,
  CheckCircle,
  AlertTriangle,
  Clock,
  ChevronDown,
  ChevronRight,
  Terminal,
  X,
  Cpu,
  Layers,
  Sparkles,
  Database,
  FileText,
  Copy,
  Check,
  Code
} from 'lucide-react';
import './AdminPanel.css';

interface AdminPanelProps {
  onClose: () => void;
}

export function AdminPanel({ onClose }: AdminPanelProps) {
  const [diskEvents, setDiskEvents] = useState<BaseLogEvent[]>([]);
  const [liveEvents, setLiveEvents] = useState<BaseLogEvent[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'requests' | 'stream' | 'analytics'>('requests');

  // Filters for Chat Requests
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'fallback' | 'error'>('all');
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('all');
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(null);
  const [copiedPayloadId, setCopiedPayloadId] = useState<string | null>(null);

  // Filters for Live Stream
  const [streamChannelFilter, setStreamChannelFilter] = useState<string>('all');
  const [streamSearch, setStreamSearch] = useState<string>('');

  const fetchLogsFromDisk = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/__api/logs');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setDiskEvents(data);
        }
      }
    } catch {
      // Fallback if API unavailable
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLogsFromDisk();

    // Fetch live ring buffer
    const updateLive = () => {
      setLiveEvents(logger.getRecentEvents());
    };
    updateLive();

    const interval = setInterval(updateLive, 2000);
    return () => clearInterval(interval);
  }, []);

  // Combine and deduplicate events from disk and memory
  const allEvents = useMemo(() => {
    const map = new Map<string, BaseLogEvent>();

    for (const ev of diskEvents) {
      const key = `${ev.timestamp}-${ev.event}-${JSON.stringify(ev.data || {})}`;
      map.set(key, ev);
    }

    for (const ev of liveEvents) {
      const key = `${ev.timestamp}-${ev.event}-${JSON.stringify(ev.data || {})}`;
      map.set(key, ev);
    }

    return Array.from(map.values());
  }, [diskEvents, liveEvents]);

  // Aggregate user chat requests and system metrics
  const { records, metrics } = useMemo(() => {
    return aggregateChatInteractions(allEvents);
  }, [allEvents]);

  // Filter records
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      // Status filter
      if (statusFilter === 'success' && r.status !== 'success') return false;
      if (statusFilter === 'fallback' && r.status !== 'fallback' && !r.usedFallback) return false;
      if (statusFilter === 'error' && r.status !== 'error') return false;

      // Model filter
      if (selectedModelFilter !== 'all' && r.model !== selectedModelFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchPrompt = r.promptText.toLowerCase().includes(q);
        const matchModel = r.model.toLowerCase().includes(q);
        const matchCommand = (r.commandType || '').toLowerCase().includes(q);
        const matchEntity = (r.entityName || '').toLowerCase().includes(q) || (r.entityIds || []).some(id => id.toLowerCase().includes(q));
        const matchError = (r.errorMessage || '').toLowerCase().includes(q);
        if (!matchPrompt && !matchModel && !matchCommand && !matchEntity && !matchError) {
          return false;
        }
      }

      return true;
    });
  }, [records, statusFilter, selectedModelFilter, searchQuery]);

  // Filter live stream logs
  const filteredStreamEvents = useMemo(() => {
    return allEvents
      .slice()
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .filter(ev => {
        if (streamChannelFilter !== 'all' && ev.channel !== streamChannelFilter) return false;
        if (streamSearch.trim()) {
          const q = streamSearch.toLowerCase();
          const matchEvent = ev.event.toLowerCase().includes(q);
          const matchChannel = ev.channel.toLowerCase().includes(q);
          const matchData = JSON.stringify(ev.data || {}).toLowerCase().includes(q);
          if (!matchEvent && !matchChannel && !matchData) return false;
        }
        return true;
      });
  }, [allEvents, streamChannelFilter, streamSearch]);

  const availableModels = useMemo(() => {
    return Array.from(new Set(records.map(r => r.model).filter(Boolean)));
  }, [records]);

  const exportAsJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({
      exportedAt: new Date().toISOString(),
      metrics,
      records,
      events: allEvents,
    }, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `spatial_notebook_admin_logs_${Date.now()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const exportAsCSV = () => {
    const headers = ['Timestamp', 'Status', 'Model', 'User Prompt', 'Latency (ms)', 'ResponseType', 'CommandType', 'Entities', 'FallbackUsed', 'ErrorMessage'];
    const rows = records.map(r => [
      `"${r.timestamp}"`,
      `"${r.status}"`,
      `"${r.model}"`,
      `"${r.promptText.replace(/"/g, '""')}"`,
      r.latencyMs ?? '',
      `"${r.responseType || ''}"`,
      `"${r.commandType || ''}"`,
      `"${(r.entityIds || []).join(', ')}"`,
      r.usedFallback ? 'true' : 'false',
      `"${(r.errorMessage || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `spatial_notebook_chat_requests_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="admin-panel-overlay">
      <div className="admin-panel-container">
        {/* Header */}
        <header className="admin-header">
          <div className="admin-title-area">
            <div className="admin-icon-wrapper">
              <Activity className="admin-title-icon" size={20} />
            </div>
            <div>
              <h2 className="admin-title">Platform Admin & AI Request Tracker</h2>
              <p className="admin-subtitle">
                Monitoring user prompts, AI responses, execution commands, and logs
              </p>
            </div>
          </div>

          <div className="admin-header-actions">
            <div className="admin-source-badge" title="Source of events">
              <Database size={13} />
              <span>Disk ({diskEvents.length})</span>
              <span className="badge-divider">•</span>
              <Terminal size={13} />
              <span>Live Buffer ({liveEvents.length})</span>
            </div>

            <button className="admin-btn secondary" onClick={fetchLogsFromDisk} title="Refresh logs from server">
              <RefreshCw size={14} className={isLoading ? 'spinning' : ''} />
              <span>Refresh</span>
            </button>

            <button className="admin-btn secondary" onClick={exportAsJSON} title="Export full JSON report">
              <Download size={14} />
              <span>JSON</span>
            </button>

            <button className="admin-btn secondary" onClick={exportAsCSV} title="Export CSV table">
              <FileText size={14} />
              <span>CSV</span>
            </button>

            <button className="admin-close-btn" onClick={onClose} title="Close Admin Panel">
              <X size={18} />
            </button>
          </div>
        </header>

        {/* KPI Metrics Dashboard */}
        <section className="admin-metrics-grid">
          <div className="metric-card">
            <div className="metric-card-header">
              <span className="metric-label">Total Prompts</span>
              <Sparkles className="metric-icon purple" size={16} />
            </div>
            <div className="metric-value">{metrics.totalPrompts}</div>
            <div className="metric-subtext">Recorded AI chat interactions</div>
          </div>

          <div className="metric-card">
            <div className="metric-card-header">
              <span className="metric-label">Success Rate</span>
              <CheckCircle className="metric-icon green" size={16} />
            </div>
            <div className="metric-value green">{metrics.successRate}%</div>
            <div className="metric-subtext">{metrics.successCount} successful requests</div>
          </div>

          <div className="metric-card">
            <div className="metric-card-header">
              <span className="metric-label">Avg AI Latency</span>
              <Clock className="metric-icon cyan" size={16} />
            </div>
            <div className="metric-value cyan">
              {metrics.avgLatencyMs > 0 ? `${metrics.avgLatencyMs} ms` : '< 5 ms'}
            </div>
            <div className="metric-subtext">Response generation time</div>
          </div>

          <div className="metric-card">
            <div className="metric-card-header">
              <span className="metric-label">Fallback / Error</span>
              <AlertTriangle className="metric-icon amber" size={16} />
            </div>
            <div className="metric-value amber">
              {metrics.fallbackCount} / {metrics.errorCount}
            </div>
            <div className="metric-subtext">Fallback triggers & failed requests</div>
          </div>
        </section>

        {/* Tab Navigation */}
        <div className="admin-tab-bar">
          <button
            className={`admin-tab ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            <Sparkles size={15} />
            <span>Chat Requests & AI Results</span>
            <span className="tab-count">{filteredRecords.length}</span>
          </button>

          <button
            className={`admin-tab ${activeTab === 'stream' ? 'active' : ''}`}
            onClick={() => setActiveTab('stream')}
          >
            <Terminal size={15} />
            <span>Live Log Stream</span>
            <span className="tab-count">{filteredStreamEvents.length}</span>
          </button>

          <button
            className={`admin-tab ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => setActiveTab('analytics')}
          >
            <Cpu size={15} />
            <span>Models & Command Analytics</span>
          </button>
        </div>

        {/* TAB 1: Chat Requests & AI Results */}
        {activeTab === 'requests' && (
          <div className="admin-tab-content">
            {/* Toolbar Filters */}
            <div className="admin-toolbar">
              <div className="search-input-wrapper">
                <Search size={14} className="search-icon" />
                <input
                  type="text"
                  placeholder="Filter prompts, models, commands, or entities..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="admin-search-input"
                />
                {searchQuery && (
                  <button className="clear-search" onClick={() => setSearchQuery('')}>
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="filter-group">
                <span className="filter-label">Status:</span>
                <div className="filter-pills">
                  {(['all', 'success', 'fallback', 'error'] as const).map(st => (
                    <button
                      key={st}
                      className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {availableModels.length > 0 && (
                <div className="filter-group">
                  <span className="filter-label">Model:</span>
                  <select
                    value={selectedModelFilter}
                    onChange={e => setSelectedModelFilter(e.target.value)}
                    className="admin-select"
                  >
                    <option value="all">All Models ({records.length})</option>
                    {availableModels.map(m => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Table View */}
            <div className="table-container">
              {filteredRecords.length === 0 ? (
                <div className="empty-state">
                  <Sparkles size={32} className="empty-icon" />
                  <h4>No matching chat requests found</h4>
                  <p>Try adjusting your search criteria or filter options.</p>
                </div>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}></th>
                      <th style={{ width: '160px' }}>Timestamp</th>
                      <th>User Prompt Request</th>
                      <th style={{ width: '140px' }}>Model</th>
                      <th style={{ width: '90px' }}>Latency</th>
                      <th style={{ width: '160px' }}>Generated Result</th>
                      <th style={{ width: '110px' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.map(rec => {
                      const isExpanded = expandedRecordId === rec.id;
                      return (
                        <tr key={rec.id} className={`table-row ${isExpanded ? 'expanded' : ''}`}>
                          <td colSpan={7} style={{ padding: 0 }}>
                            <div
                              className="row-header"
                              onClick={() => setExpandedRecordId(isExpanded ? null : rec.id)}
                            >
                              <div style={{ width: '40px', display: 'flex', justifyContent: 'center' }}>
                                {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              </div>
                              <div style={{ width: '160px' }} className="cell-time">
                                {new Date(rec.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                <span className="cell-date">{new Date(rec.timestamp).toLocaleDateString()}</span>
                              </div>
                              <div className="cell-prompt">
                                <span className="prompt-text">{rec.promptText}</span>
                                {rec.isQuickPrompt && (
                                  <span className="badge quick-prompt">Quick Prompt</span>
                                )}
                              </div>
                              <div style={{ width: '140px' }} className="cell-model">
                                <code>{rec.model}</code>
                              </div>
                              <div style={{ width: '90px' }} className="cell-latency">
                                {typeof rec.latencyMs === 'number' ? `${rec.latencyMs} ms` : 'N/A'}
                              </div>
                              <div style={{ width: '160px' }} className="cell-result">
                                {rec.commandType ? (
                                  <span className="command-tag">
                                    {rec.commandType}
                                    {rec.entityName && ` (${rec.entityName})`}
                                  </span>
                                ) : (
                                  <span className="text-tag">{rec.responseType || 'Text response'}</span>
                                )}
                              </div>
                              <div style={{ width: '110px' }} className="cell-status">
                                <span className={`status-badge ${rec.status}`}>
                                  {rec.status === 'success' && <CheckCircle size={12} />}
                                  {rec.status === 'fallback' && <AlertTriangle size={12} />}
                                  {rec.status === 'error' && <X size={12} />}
                                  {rec.status.toUpperCase()}
                                </span>
                              </div>
                            </div>

                            {/* Expanded Details Accordion */}
                            {isExpanded && (
                              <div className="row-details">
                                <div className="details-grid">
                                  <div className="details-box">
                                    <h5>Full User Request</h5>
                                    <blockquote className="prompt-quote">{rec.promptText}</blockquote>
                                    <div className="details-meta">
                                      <span>Character Length: {rec.promptLength}</span>
                                      {rec.quickPromptLabel && <span>Label: {rec.quickPromptLabel}</span>}
                                    </div>
                                  </div>

                                  <div className="details-box">
                                    <h5>AI Generation Details</h5>
                                    <div className="kv-grid">
                                      <div><span className="kv-key">Model:</span> <code>{rec.model}</code></div>
                                      <div><span className="kv-key">Response Type:</span> {rec.responseType || 'N/A'}</div>
                                      <div><span className="kv-key">Command:</span> <code>{rec.commandType || 'None'}</code></div>
                                      <div><span className="kv-key">Used Fallback:</span> {rec.usedFallback ? 'Yes (Local Engine)' : 'No (Live API)'}</div>
                                      {rec.entityIds && rec.entityIds.length > 0 && (
                                        <div><span className="kv-key">Created/Target Entities:</span> {rec.entityIds.join(', ')}</div>
                                      )}
                                      {rec.errorMessage && (
                                        <div className="error-message-box">
                                          <AlertTriangle size={14} />
                                          <span>{rec.errorMessage}</span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Generated AI Payload JSON Section */}
                                <div className="payload-section">
                                  <div className="payload-header">
                                    <div className="payload-title-group">
                                      <Code size={15} className="purple-icon" />
                                      <h5>Generated AI Payload / Result JSON</h5>
                                    </div>
                                    {Boolean(rec.generatedPayload) && (
                                      <button
                                        className="admin-btn secondary small copy-payload-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const jsonStr = JSON.stringify(rec.generatedPayload, null, 2);
                                          navigator.clipboard.writeText(jsonStr);
                                          setCopiedPayloadId(rec.id);
                                          setTimeout(() => setCopiedPayloadId(null), 2000);
                                        }}
                                        title="Copy payload JSON to clipboard"
                                      >
                                        {copiedPayloadId === rec.id ? (
                                          <>
                                            <Check size={12} style={{ color: '#4ade80' }} />
                                            <span style={{ color: '#4ade80' }}>Copied!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={12} />
                                            <span>Copy JSON</span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </div>
                                  <div className="payload-content">
                                    <pre className="payload-code">
                                      {rec.generatedPayload
                                        ? JSON.stringify(rec.generatedPayload, null, 2)
                                        : '// No payload generated'}
                                    </pre>
                                  </div>
                                </div>

                                {/* Raw Log Event Sequence */}
                                <div className="raw-events-section">
                                  <h5>Log Trace Sequence ({rec.rawEvents.length} events)</h5>
                                  <div className="raw-events-list">
                                    {rec.rawEvents.map((ev, idx) => (
                                      <div key={idx} className="raw-event-item">
                                        <span className="raw-time">{new Date(ev.timestamp).toLocaleTimeString()}</span>
                                        <span className={`channel-badge ${ev.channel}`}>{ev.channel}</span>
                                        <span className="raw-name">{ev.event}</span>
                                        <pre className="raw-data">{JSON.stringify(ev.data || {}, null, 1)}</pre>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Live Log Stream */}
        {activeTab === 'stream' && (
          <div className="admin-tab-content">
            <div className="admin-toolbar">
              <div className="search-input-wrapper">
                <Search size={14} className="search-icon" />
                <input
                  type="text"
                  placeholder="Filter log stream by event name, channel, or payload data..."
                  value={streamSearch}
                  onChange={e => setStreamSearch(e.target.value)}
                  className="admin-search-input"
                />
                {streamSearch && (
                  <button className="clear-search" onClick={() => setStreamSearch('')}>
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="filter-group">
                <span className="filter-label">Channel:</span>
                <div className="filter-pills">
                  {(['all', 'ai', 'command', 'world', 'module', 'error', 'session'] as const).map(ch => (
                    <button
                      key={ch}
                      className={`filter-pill ${streamChannelFilter === ch ? 'active' : ''}`}
                      onClick={() => setStreamChannelFilter(ch)}
                    >
                      {ch.charAt(0).toUpperCase() + ch.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="stream-container">
              {filteredStreamEvents.length === 0 ? (
                <div className="empty-state">
                  <Terminal size={32} className="empty-icon" />
                  <h4>No log events match your filter</h4>
                </div>
              ) : (
                <div className="stream-list">
                  {filteredStreamEvents.map((ev, idx) => (
                    <div key={idx} className={`stream-item level-${ev.level}`}>
                      <div className="stream-item-header">
                        <span className="stream-time">{new Date(ev.timestamp).toLocaleTimeString()}</span>
                        <span className={`channel-badge ${ev.channel}`}>{ev.channel}</span>
                        <span className="stream-event-name">{ev.event}</span>
                        <span className={`level-tag ${ev.level}`}>{ev.level.toUpperCase()}</span>
                      </div>
                      {ev.data && Object.keys(ev.data).length > 0 && (
                        <pre className="stream-payload">{JSON.stringify(ev.data, null, 2)}</pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Models & Command Analytics */}
        {activeTab === 'analytics' && (
          <div className="admin-tab-content">
            <div className="analytics-grid">
              <div className="analytics-card">
                <div className="card-header">
                  <Cpu size={18} className="purple" />
                  <h4>Model Usage Distribution</h4>
                </div>
                <div className="analytics-list">
                  {Object.entries(metrics.modelBreakdown).length === 0 ? (
                    <p className="no-data">No model data recorded yet.</p>
                  ) : (
                    Object.entries(metrics.modelBreakdown).map(([model, count]) => {
                      const pct = Math.round((count / metrics.totalPrompts) * 100);
                      return (
                        <div key={model} className="analytics-item">
                          <div className="item-label">
                            <code>{model}</code>
                            <span className="item-count">{count} requests ({pct}%)</span>
                          </div>
                          <div className="progress-bar-bg">
                            <div className="progress-bar-fill purple" style={{ width: `${pct}%` }}></div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="analytics-card">
                <div className="card-header">
                  <Layers size={18} className="cyan" />
                  <h4>Spatial Commands Generated</h4>
                </div>
                <div className="analytics-list">
                  {Object.entries(metrics.commandTypeBreakdown).length === 0 ? (
                    <p className="no-data">No spatial commands generated yet.</p>
                  ) : (
                    Object.entries(metrics.commandTypeBreakdown).map(([cmd, count]) => {
                      const totalCmds = Object.values(metrics.commandTypeBreakdown).reduce((a, b) => a + b, 0);
                      const pct = Math.round((count / totalCmds) * 100);
                      return (
                        <div key={cmd} className="analytics-item">
                          <div className="item-label">
                            <code>{cmd}</code>
                            <span className="item-count">{count} executions ({pct}%)</span>
                          </div>
                          <div className="progress-bar-bg">
                            <div className="progress-bar-fill cyan" style={{ width: `${pct}%` }}></div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="analytics-card">
                <div className="card-header">
                  <Activity size={18} className="green" />
                  <h4>Execution Status Ratio</h4>
                </div>
                <div className="analytics-list">
                  <div className="analytics-item">
                    <div className="item-label">
                      <span>Direct AI Model Success</span>
                      <span className="item-count">{metrics.successCount - metrics.fallbackCount} ({Math.round(((metrics.successCount - metrics.fallbackCount) / (metrics.totalPrompts || 1)) * 100)}%)</span>
                    </div>
                    <div className="progress-bar-bg">
                      <div className="progress-bar-fill green" style={{ width: `${Math.round(((metrics.successCount - metrics.fallbackCount) / (metrics.totalPrompts || 1)) * 100)}%` }}></div>
                    </div>
                  </div>

                  <div className="analytics-item">
                    <div className="item-label">
                      <span>Local Rule-Engine Fallback</span>
                      <span className="item-count">{metrics.fallbackCount} ({Math.round((metrics.fallbackCount / (metrics.totalPrompts || 1)) * 100)}%)</span>
                    </div>
                    <div className="progress-bar-bg">
                      <div className="progress-bar-fill amber" style={{ width: `${Math.round((metrics.fallbackCount / (metrics.totalPrompts || 1)) * 100)}%` }}></div>
                    </div>
                  </div>

                  <div className="analytics-item">
                    <div className="item-label">
                      <span>Errors & Failed Prompts</span>
                      <span className="item-count">{metrics.errorCount} ({Math.round((metrics.errorCount / (metrics.totalPrompts || 1)) * 100)}%)</span>
                    </div>
                    <div className="progress-bar-bg">
                      <div className="progress-bar-fill red" style={{ width: `${Math.round((metrics.errorCount / (metrics.totalPrompts || 1)) * 100)}%` }}></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
