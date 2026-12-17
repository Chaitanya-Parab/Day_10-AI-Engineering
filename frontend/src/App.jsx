import { useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  ArrowDown,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  FileUp,
  GitCompareArrows,
  Layers3,
  LoaderCircle,
  ScanText,
  Sparkles,
  X,
} from "lucide-react";

const SEPARATOR_OPTIONS = [
  { value: "paragraph", label: "Paragraph breaks", sample: "\\n\\n" },
  { value: "newline", label: "New lines", sample: "\\n" },
  { value: "sentence", label: "Sentence endings", sample: ". " },
];

const initialSeparators = ["paragraph", "newline", "sentence"];

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "Request failed.";
    throw new Error(detail);
  }
  return data;
}

function MetricCard({ label, value, suffix, icon: Icon, tone }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}>
        <Icon size={17} strokeWidth={2} />
      </div>
      <div className="metric-copy">
        <span className="metric-label">{label}</span>
        <strong>
          {value}
          {suffix && <small>{suffix}</small>}
        </strong>
      </div>
    </article>
  );
}

function ChunkCard({ chunk, expanded, onToggle, previousChunk }) {
  const repeatedText = chunk.overlap_prefix_length
    ? chunk.text.slice(0, chunk.overlap_prefix_length)
    : "";
  const uniqueText = chunk.text.slice(chunk.overlap_prefix_length);
  const overlapMatches = previousChunk && repeatedText
    ? previousChunk.text.endsWith(repeatedText)
    : false;

  return (
    <article className={`chunk-card ${expanded ? "is-expanded" : ""}`}>
      <button className="chunk-header" onClick={onToggle} aria-expanded={expanded}>
        <span className="chunk-number">{String(chunk.id).padStart(2, "0")}</span>
        <span className="chunk-heading">
          <strong>Chunk {String(chunk.id).padStart(2, "0")}</strong>
          <span>
            {chunk.character_count} characters
            {chunk.page_number ? ` · Page ${chunk.page_number}` : ""}
          </span>
        </span>
        <span className="chunk-badges">
          {chunk.overlap_prefix_length > 0 && (
            <span className="overlap-badge">{chunk.overlap_prefix_length} overlap</span>
          )}
          <ChevronDown className="expand-icon" size={17} />
        </span>
      </button>
      {expanded && (
        <div className="chunk-body">
          <div className="chunk-meta">
            <span><FileText size={13} /> {chunk.source_filename}</span>
            {chunk.section_heading && (
              <span><BookOpen size={13} /> {chunk.section_heading}</span>
            )}
          </div>
          <p className="chunk-text">
            {repeatedText && (
              <mark className={`overlap-text ${overlapMatches ? "" : "overlap-unverified"}`}>
                {repeatedText}
              </mark>
            )}
            {uniqueText}
          </p>
          {chunk.overlap_prefix_length > 0 && (
            <div className="overlap-legend">
              <span className="legend-swatch" />
              Repeated from the previous chunk
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function App() {
  const fileInput = useRef(null);
  const [sourceMode, setSourceMode] = useState("text");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState("");
  const [sources, setSources] = useState([]);
  const [pageCount, setPageCount] = useState(0);
  const [chunkSize, setChunkSize] = useState(500);
  const [overlap, setOverlap] = useState(80);
  const [separators, setSeparators] = useState(initialSeparators);
  const [chunks, setChunks] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [expandedChunks, setExpandedChunks] = useState(() => new Set([1]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [compareSize, setCompareSize] = useState(800);
  const [compareOverlap, setCompareOverlap] = useState(120);
  const [comparison, setComparison] = useState(null);
  const [comparisonBusy, setComparisonBusy] = useState(false);

  const totalCharacters = text.length;
  const isEmpty = !text.trim();
  const averageLabel = useMemo(
    () => (analytics?.average_chunk_size ?? 0).toLocaleString(),
    [analytics],
  );

  function updateText(value) {
    setText(value);
    setFilename("");
    setSources([]);
    setPageCount(0);
    setChunks([]);
    setAnalytics(null);
    setComparison(null);
    setError("");
  }

  function toggleSeparator(value) {
    setSeparators((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  async function uploadFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Choose a PDF file. Pasted text is available in the Text tab.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/documents/extract", {
        method: "POST",
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(typeof result.detail === "string" ? result.detail : "Could not read this file.");
      }
      setText(result.text);
      setFilename(result.filename);
      setSourceMode("pdf");
      setSources(result.sources);
      setPageCount(result.page_count);
      setChunks([]);
      setAnalytics(null);
      setComparison(null);
    } catch (uploadError) {
      setError(uploadError.message || "Could not read this file.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function handleUpload(event) {
    uploadFile(event.target.files?.[0]);
  }

  function currentPayload(size = chunkSize, overlapValue = overlap) {
    return {
      text,
      source_filename: filename || "Pasted text",
      sources,
      chunk_size: Number(size),
      overlap: Number(overlapValue),
      separators,
    };
  }

  async function generateChunks(event) {
    event.preventDefault();
    setError("");
    setComparison(null);
    setBusy(true);
    try {
      const result = await postJson("/api/chunks", currentPayload());
      setChunks(result.chunks);
      setAnalytics({
        ...result.metadata,
        page_count: pageCount,
      });
      setExpandedChunks(new Set(result.chunks.length ? [1] : []));
    } catch (requestError) {
      setError(requestError.message || "Could not generate chunks.");
    } finally {
      setBusy(false);
    }
  }

  async function compareConfigs() {
    setError("");
    setComparison(null);
    setComparisonBusy(true);
    try {
      const [current, alternate] = await Promise.all([
        postJson("/api/chunks", currentPayload()),
        postJson("/api/chunks", currentPayload(compareSize, compareOverlap)),
      ]);
      setComparison({
        currentCount: current.metadata.total_chunks,
        alternateCount: alternate.metadata.total_chunks,
        difference: alternate.metadata.total_chunks - current.metadata.total_chunks,
      });
    } catch (requestError) {
      setError(requestError.message || "Could not compare these settings.");
    } finally {
      setComparisonBusy(false);
    }
  }

  function switchSourceMode(mode) {
    if (mode === sourceMode) return;
    setSourceMode(mode);
    setText("");
    setFilename("");
    setSources([]);
    setPageCount(0);
    setChunks([]);
    setAnalytics(null);
    setComparison(null);
    setError("");
  }

  function toggleChunk(chunkId) {
    setExpandedChunks((current) => {
      const next = new Set(current);
      if (next.has(chunkId)) next.delete(chunkId);
      else next.add(chunkId);
      return next;
    });
  }

  const overlapError = overlap >= chunkSize;
  const compareSizeValue = Number(compareSize);
  const compareOverlapValue = Number(compareOverlap);
  const compareConfigError =
    !Number.isInteger(compareSizeValue) || compareSizeValue < 100 || compareSizeValue > 1500
      ? "Chunk size must be between 100 and 1500 characters."
      : !Number.isInteger(compareOverlapValue) || compareOverlapValue < 0 || compareOverlapValue > 500
        ? "Overlap must be between 0 and 500 characters."
        : compareOverlapValue >= compareSizeValue
          ? "Overlap must be smaller than chunk size."
          : "";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="ChunkLab home">
          <span className="brand-mark"><Layers3 size={19} /></span>
          <span>chunk<span>lab</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#workspace"><ScanText size={17} /> Chunk visualizer</a>
          <a className="nav-item" href="#comparison"><GitCompareArrows size={17} /> Compare settings</a>
          <a className="nav-item" href="#analytics"><AlignLeft size={17} /> Analytics</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="tip-icon"><Sparkles size={16} /></span>
            <strong>Built for RAG learners</strong>
            <p>See exactly how splitting strategies shape your retrieval context.</p>
          </div>
          <div className="sidebar-status"><span /> Local processing · No LLM</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>Chunk visualizer</strong></div>
          <div className="topbar-right">
            <span className="local-pill"><span /> Local playground</span>
            <button className="help-button" title="About character-based chunking" aria-label="About chunking"><CircleHelp size={18} /></button>
          </div>
        </header>

        <div className="page-content">
          <section className="page-intro">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> RAG CONCEPT PLAYGROUND</div>
              <h1>Text chunking <span>visualizer</span></h1>
              <p>Explore how document splitting shapes the context your retrieval pipeline can find.</p>
            </div>
            <div className="intro-note"><span className="note-icon"><Sparkles size={15} /></span> Character-based · No AI calls</div>
          </section>

          <section className="workspace-grid" id="workspace">
            <article className="panel document-panel">
              <div className="panel-heading">
                <div>
                  <div className="section-kicker">01 <span>·</span> SOURCE DOCUMENT</div>
                  <h2>Choose an input</h2>
                </div>
              </div>
              <div className="source-mode-tabs" role="tablist" aria-label="Source type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "text"}
                  className={sourceMode === "text" ? "active" : ""}
                  onClick={() => switchSourceMode("text")}
                >
                  <AlignLeft size={14} /> Text
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "pdf"}
                  className={sourceMode === "pdf" ? "active" : ""}
                  onClick={() => switchSourceMode("pdf")}
                >
                  <FileText size={14} /> PDF
                </button>
              </div>
              {sourceMode === "text" ? (
                <>
                  <div className="editor-label">
                    <span><AlignLeft size={14} /> Pasted text</span>
                    <span className="char-count">{totalCharacters.toLocaleString()} characters</span>
                  </div>
                  <textarea
                    className="document-editor"
                    value={text}
                    onChange={(event) => updateText(event.target.value)}
                    placeholder="Paste or type your text here…"
                    aria-label="Document text"
                  />
                  <div className="document-footer">
                    <span className="file-indicator"><AlignLeft size={13} /> Text input</span>
                    <span>Custom text</span>
                  </div>
                </>
              ) : (
                <>
              <button
                className="upload-zone"
                onClick={() => fileInput.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  uploadFile(event.dataTransfer.files?.[0]);
                }}
                disabled={busy}
              >
                <span className="upload-icon"><FileUp size={19} /></span>
                <span className="upload-copy"><strong>Drop a PDF or <em>browse</em></strong><small>PDF only · Up to 20 MB</small></span>
                <ArrowUpRight size={15} className="upload-arrow" />
              </button>
              <input ref={fileInput} className="visually-hidden" type="file" accept=".pdf,application/pdf" onChange={handleUpload} />
              {filename && (
                <>
              <div className="editor-label">
                <span><FileText size={14} /> Extracted text preview</span>
                <span className="char-count">{totalCharacters.toLocaleString()} characters</span>
              </div>
              <textarea
                className="document-editor"
                value={text}
                readOnly
                aria-label="Extracted PDF text"
              />
              <div className="document-footer">
                <span className="file-indicator"><FileText size={13} /> {filename || "Pasted text"}</span>
                {pageCount > 0 && <span>{pageCount} {pageCount === 1 ? "page" : "pages"} detected</span>}
              </div>
                </>
              )}
                </>
              )}
            </article>

            <form className="panel config-panel" onSubmit={generateChunks}>
              <div className="panel-heading">
                <div>
                  <div className="section-kicker">02 <span>·</span> SPLITTING RULES</div>
                  <h2>Chunk settings</h2>
                </div>
                <span className="unit-tag">CHARACTERS</span>
              </div>
              <label className="range-field">
                <span className="field-top"><strong>Chunk size</strong><span><b>{chunkSize}</b> chars</span></span>
                <input type="range" min="100" max="1500" step="10" value={chunkSize} onChange={(event) => {
                  const value = Number(event.target.value);
                  setChunkSize(value);
                  setOverlap((current) => Math.min(current, value - 1));
                }} />
                <span className="range-limits"><span>100</span><span>1,500</span></span>
              </label>
              <label className="range-field overlap-field">
                <span className="field-top"><strong>Chunk overlap</strong><span><b>{overlap}</b> chars</span></span>
                <input type="range" min="0" max={Math.min(500, chunkSize - 1)} step="5" value={Math.min(overlap, chunkSize - 1)} onChange={(event) => setOverlap(Number(event.target.value))} />
                <span className="range-limits"><span>0</span><span>{Math.min(500, chunkSize - 1)}</span></span>
              </label>
              {overlapError && <p className="field-error">Overlap must be smaller than chunk size.</p>}
              <div className="separator-section">
                <div className="separator-title"><strong>Preferred separators</strong><span>In priority order</span></div>
                <div className="separator-list">
                  {SEPARATOR_OPTIONS.map((option) => (
                    <label className="separator-option" key={option.value}>
                      <input type="checkbox" checked={separators.includes(option.value)} onChange={() => toggleSeparator(option.value)} />
                      <span className="custom-check"><Check size={12} /></span>
                      <span>{option.label}</span><code>{option.sample}</code>
                    </label>
                  ))}
                </div>
                <p className="fallback-note"><span>↳</span> Character fallback handles long passages without a natural break.</p>
              </div>
              <button className="primary-button" type="submit" disabled={busy || isEmpty || overlapError || separators.length === 0}>
                {busy ? <LoaderCircle className="spin" size={17} /> : <Layers3 size={16} />}
                {busy ? "Working…" : "Generate chunks"}
                {!busy && <ArrowDown size={15} />}
              </button>
              {error && <div className="error-message"><X size={15} />{error}</div>}
            </form>
          </section>

          {isEmpty && <div className="empty-alert">Add some document text before generating chunks.</div>}

          <section className="analytics-section" id="analytics">
            <div className="section-heading-row">
              <div>
                <div className="section-kicker">03 <span>·</span> AT A GLANCE</div>
                <h2>Chunking analytics</h2>
              </div>
              {analytics && <span className="live-tag"><span /> UPDATED JUST NOW</span>}
            </div>
            <div className="metrics-grid">
              <MetricCard label="Total characters" value={totalCharacters.toLocaleString()} icon={AlignLeft} tone="violet" />
              <MetricCard label="Total chunks" value={analytics?.total_chunks ?? "—"} icon={Layers3} tone="blue" />
              <MetricCard label="Average size" value={analytics ? averageLabel : "—"} suffix={analytics ? "chars" : ""} icon={ScanText} tone="mint" />
              <MetricCard label="Largest chunk" value={analytics?.largest_chunk ?? "—"} suffix={analytics ? "chars" : ""} icon={ArrowUpRight} tone="amber" />
              <MetricCard label="Smallest chunk" value={analytics?.smallest_chunk ?? "—"} suffix={analytics ? "chars" : ""} icon={ArrowDown} tone="rose" />
              <MetricCard label="Overlap" value={analytics ? `${analytics.overlap_size}` : "—"} suffix={analytics ? "chars" : ""} icon={GitCompareArrows} tone="indigo" />
              <MetricCard label="Document pages" value={pageCount || "—"} icon={FileText} tone="slate" />
            </div>
          </section>

          <section className="results-section">
            <div className="section-heading-row results-title-row">
              <div>
                <div className="section-kicker">04 <span>·</span> OUTPUT</div>
                <h2>Generated chunks <span className="count-pill">{chunks.length}</span></h2>
              </div>
              {chunks.length > 0 && (
                <div className="legend-inline"><span className="legend-swatch" /> Overlap <span className="legend-divider" /> <span className="unique-swatch" /> Unique text</div>
              )}
            </div>
            {busy && (
              <div className="loading-state"><LoaderCircle className="spin" size={21} /><span>Splitting your document…</span></div>
            )}
            {!busy && chunks.length === 0 && (
              <div className="empty-state">
                <span className="empty-icon"><Layers3 size={22} /></span>
                <strong>Your chunks will show up here</strong>
                <p>Choose your splitting rules, then generate chunks to explore the result.</p>
              </div>
            )}
            {!busy && chunks.length > 0 && (
              <div className="chunk-list">
                {chunks.map((chunk, index) => (
                  <ChunkCard
                    key={`${chunk.id}-${chunk.start}`}
                    chunk={chunk}
                    previousChunk={chunks[index - 1]}
                    expanded={expandedChunks.has(chunk.id)}
                    onToggle={() => toggleChunk(chunk.id)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="comparison-section" id="comparison">
            <div className="comparison-copy">
              <div className="section-kicker">05 <span>·</span> EXPERIMENT</div>
              <h2>Compare chunk settings</h2>
              <p>See how size and overlap change the number of searchable pieces—and the context each one carries.</p>
              <div className="tradeoff-note">
                <span className="tradeoff-icon"><Sparkles size={15} /></span>
                <span><strong>Smaller chunks</strong> can be more precise, while <strong>larger chunks</strong> keep more surrounding context. Overlap helps ideas spanning a boundary stay together.</span>
              </div>
            </div>
            <div className="comparison-control">
              <div className="compare-fields">
                <label>Chunk size <div className="number-input"><input type="number" min="100" max="1500" step="10" value={compareSize} onChange={(event) => setCompareSize(event.target.value)} /><span>chars</span></div></label>
                <label>Overlap <div className="number-input"><input type="number" min="0" max="500" step="5" value={compareOverlap} onChange={(event) => setCompareOverlap(event.target.value)} /><span>chars</span></div></label>
              </div>
              {compareConfigError && <p className="field-error">{compareConfigError}</p>}
              <button className="secondary-button" onClick={compareConfigs} disabled={comparisonBusy || isEmpty || Boolean(compareConfigError) || separators.length === 0}>
                {comparisonBusy ? <LoaderCircle className="spin" size={15} /> : <GitCompareArrows size={15} />}
                Compare with current
              </button>
              {comparison && (
                <div className="comparison-result">
                  <div><span>Current</span><strong>{comparison.currentCount}</strong><small>{chunkSize} chars · {overlap} overlap</small></div>
                  <div className="comparison-arrow"><GitCompareArrows size={16} /></div>
                  <div><span>Alternative</span><strong>{comparison.alternateCount}</strong><small>{compareSize} chars · {compareOverlap} overlap</small></div>
                  <p>
                    {comparison.difference === 0
                      ? "Both settings create the same number of chunks."
                      : `${Math.abs(comparison.difference)} ${Math.abs(comparison.difference) === 1 ? "chunk" : "chunks"} ${comparison.difference > 0 ? "more" : "fewer"} with the alternative settings.`}
                  </p>
                </div>
              )}
            </div>
          </section>

          <footer className="page-footer">
            <span><span className="footer-mark"><Layers3 size={13} /></span> ChunkLab <span className="footer-dot">·</span> Learn chunking by seeing it.</span>
            <span>Character-based splitting <span className="footer-dot">·</span> No LLM required</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

export default App;
