// Knowledge & Recall — local file/folder indexing and search.
// Like NUS recall: indexes your folders so you can ask "where did I put..."
// Everything stays on your machine. No cloud, no AI needed for search.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, extname, basename, relative } from 'node:path'
import { createHash } from 'node:crypto'

// Supported file types for indexing
const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.rst', '.org',
  '.js', '.jsx', '.ts', '.tsx', '.json', '.yaml', '.yml', '.toml',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.c', '.cpp', '.h', '.hpp',
  '.cs', '.php', '.swift', '.scala', '.clj', '.ex', '.exs', '.erl',
  '.html', '.htm', '.css', '.scss', '.less', '.vue', '.svelte',
  '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
  '.sql', '.graphql', '.proto',
  '.csv', '.tsv', '.log',
  '.xml', '.svg',
  '.ini', '.cfg', '.conf', '.env',
])

const DOC_EXTS = new Set(['.pdf', '.docx', '.doc', '.odt', '.rtf'])

const MAX_FILE_SIZE = 1024 * 1024 // 1MB text files only
const SNIPPET_LEN = 200
const MAX_RESULTS = 20

/**
 * In-memory index. Persisted by the adapter (main.js stores to localStorage/JSON).
 * Structure: Map<filepath, { path, name, ext, mtime, size, content, words: Set }>
 */
class RecallIndex {
  constructor() {
    this.files = new Map()
    this.wordIndex = new Map() // word -> Set<filepath>
    this.lastScan = 0
  }

  toJSON() {
    return {
      files: [...this.files.values()].map((f) => ({
        ...f,
        words: [...f.words],
      })),
      lastScan: this.lastScan,
    }
  }

  static fromJSON(data) {
    const idx = new RecallIndex()
    if (!data || !data.files) return idx
    for (const f of data.files) {
      idx.files.set(f.path, {
        ...f,
        words: new Set(f.words || []),
      })
      for (const w of f.words || []) {
        if (!idx.wordIndex.has(w)) idx.wordIndex.set(w, new Set())
        idx.wordIndex.get(w).add(f.path)
      }
    }
    idx.lastScan = data.lastScan || 0
    return idx
  }

  clear() {
    this.files.clear()
    this.wordIndex.clear()
    this.lastScan = 0
  }

  addFile(filePath, content) {
    const ext = extname(filePath).toLowerCase()
    const name = basename(filePath)
    const stat = existsSync(filePath) ? statSync(filePath) : { mtime: Date.now(), size: content.length }

    // Tokenize content into words for inverted index
    const words = new Set(
      content
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && w.length <= 64),
    )

    // Remove old index entries for this file
    const old = this.files.get(filePath)
    if (old) {
      for (const w of old.words) {
        this.wordIndex.get(w)?.delete(filePath)
        if (this.wordIndex.get(w)?.size === 0) this.wordIndex.delete(w)
      }
    }

    // Add to inverted index
    for (const w of words) {
      if (!this.wordIndex.has(w)) this.wordIndex.set(w, new Set())
      this.wordIndex.get(w).add(filePath)
    }

    this.files.set(filePath, {
      path: filePath,
      name,
      ext,
      mtime: stat.mtimeMs || stat.mtime,
      size: stat.size,
      content: content.slice(0, MAX_FILE_SIZE),
      words,
    })
  }

  /**
   * Search the index. Returns ranked results.
   * Supports multi-word queries — files matching more words rank higher.
   */
  search(query) {
    const qWords = query
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)

    if (qWords.length === 0) return []

    const scores = new Map() // filepath -> { score, matched: Set }

    for (const qw of qWords) {
      // Exact word match
      const exact = this.wordIndex.get(qw)
      if (exact) {
        for (const fp of exact) {
          if (!scores.has(fp)) scores.set(fp, { score: 0, matched: new Set() })
          const s = scores.get(fp)
          s.score += 3
          s.matched.add(qw)
        }
      }
      // Prefix/substring match (slower, for partial terms)
      for (const [indexedWord, paths] of this.wordIndex) {
        if (indexedWord.includes(qw) && indexedWord !== qw) {
          for (const fp of paths) {
            if (!scores.has(fp)) scores.set(fp, { score: 0, matched: new Set() })
            const s = scores.get(fp)
            s.score += 1
            s.matched.add(qw)
          }
        }
      }
    }

    // Boost: files matching ALL query words rank higher
    for (const [fp, s] of scores) {
      if (s.matched.size === qWords.length) s.score += 5
    }

    return [...scores.entries()]
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, MAX_RESULTS)
      .map(([fp, s]) => {
        const file = this.files.get(fp)
        if (!file) return null
        // Find snippet around first matched word
        let snippet = ''
        const lowerContent = file.content.toLowerCase()
        const firstMatch = qWords.find((qw) => lowerContent.includes(qw))
        if (firstMatch) {
          const idx = lowerContent.indexOf(firstMatch)
          const start = Math.max(0, idx - SNIPPET_LEN / 2)
          const end = Math.min(file.content.length, idx + SNIPPET_LEN / 2)
          snippet = (start > 0 ? '...' : '') +
            file.content.slice(start, end).trim() +
            (end < file.content.length ? '...' : '')
        }
        return {
          path: file.path,
          name: file.name,
          ext: file.ext,
          score: s.score,
          matchedWords: [...s.matched],
          snippet,
          modified: new Date(file.mtime).toISOString(),
        }
      })
      .filter(Boolean)
  }

  getStats() {
    return {
      files: this.files.size,
      words: this.wordIndex.size,
      lastScan: this.lastScan,
      size: [...this.files.values()].reduce((sum, f) => sum + f.size, 0),
    }
  }
}

// Walk a directory recursively, yielding text-readable file paths
function* walkDir(dirPath, maxDepth = 10, depth = 0, ignore = new Set()) {
  if (depth > maxDepth) return
  let entries
  try {
    entries = readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    // Skip common ignore dirs
    if (entry.isDirectory()) {
      if (ignore.has(entry.name) || entry.name.startsWith('.') || entry.name === 'node_modules') continue
      yield* walkDir(join(dirPath, entry.name), maxDepth, depth + 1, ignore)
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase()
      if (TEXT_EXTS.has(ext)) {
        const full = join(dirPath, entry.name)
        try {
          const stat = statSync(full)
          if (stat.size <= MAX_FILE_SIZE) yield full
        } catch {}
      }
    }
  }
}

// Default ignore directories
const DEFAULT_IGNORE = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out',
  '.cache', '.local', '__pycache__', '.venv', 'venv', 'target',
  '.next', '.nuxt', '.output', '.parcel-cache', '.turbo',
])

/**
 * Index a folder. Returns the RecallIndex populated with file contents.
 */
export function indexFolder(folderPath, opts = {}) {
  const index = opts.index || new RecallIndex()
  const ignore = new Set([...DEFAULT_IGNORE, ...(opts.ignore || [])])
  const maxDepth = opts.maxDepth || 10

  let count = 0
  for (const filePath of walkDir(folderPath, maxDepth, 0, ignore)) {
    try {
      const content = readFileSync(filePath, 'utf-8')
      index.addFile(filePath, content)
      count++
    } catch {}
  }
  index.lastScan = Date.now()
  return { index, count }
}

/**
 * Index a single file.
 */
export function indexFile(filePath, existingIndex) {
  const index = existingIndex || new RecallIndex()
  try {
    const content = readFileSync(filePath, 'utf-8')
    index.addFile(filePath, content)
    return { index, ok: true }
  } catch (e) {
    return { index, ok: false, error: e.message }
  }
}

export { RecallIndex, TEXT_EXTS, DOC_EXTS, walkDir, DEFAULT_IGNORE }
