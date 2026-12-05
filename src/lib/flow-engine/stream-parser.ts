/**
 * String-aware incremental JSON stream parser for DecisionFlowGraph LLM output.
 * Extracts `rootTitle`/`rootSummary`/`rootTakeaway`/`rootDrillPrompts`/`conditionChips`
 * as soon as they close, and yields each `branches[i]` object the instant its closing `}`
 * arrives in the token stream — zero fragile regex hacks.
 */

export interface IncrementalFlowDelta<TRoot = Record<string, unknown>, TBranch = Record<string, unknown>> {
  rootMeta?: TRoot;
  newBranches: TBranch[];
}

function findMatchingEnd(text: string, startIdx: number, openCh: '{' | '[', closeCh: '}' | ']'): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openCh) {
      depth += 1;
    } else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Find the byte index of the value immediately following a top-level JSON key inside
 * a partial JSON object (at brace depth === 1).
 */
function findTopLevelKeyValueStart(jsonText: string, targetKey: string): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < jsonText.length; i += 1) {
    const ch = jsonText[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '{' || ch === '[') {
      depth += 1;
      continue;
    }
    if (ch === '}' || ch === ']') {
      depth -= 1;
      continue;
    }

    if (ch === '"' && depth === 1) {
      // Read full string literal
      let j = i + 1;
      let strEsc = false;
      while (j < jsonText.length) {
        const c2 = jsonText[j];
        if (strEsc) {
          strEsc = false;
        } else if (c2 === '\\') {
          strEsc = true;
        } else if (c2 === '"') {
          break;
        }
        j += 1;
      }
      if (j >= jsonText.length) return -1;
      const key = jsonText.slice(i + 1, j);
      let k = j + 1;
      while (k < jsonText.length && /\s/.test(jsonText[k])) k += 1;
      if (jsonText[k] === ':') {
        k += 1;
        while (k < jsonText.length && /\s/.test(jsonText[k])) k += 1;
        if (key === targetKey) {
          return k < jsonText.length ? k : -1;
        }
      }
      i = j;
    }
  }
  return -1;
}

function parseTopLevelValue<T>(jsonText: string, key: string): { found: boolean; value?: T } {
  const valStart = findTopLevelKeyValueStart(jsonText, key);
  if (valStart < 0) return { found: false };
  const first = jsonText[valStart];

  if (first === '"') {
    let j = valStart + 1;
    let esc = false;
    while (j < jsonText.length) {
      const ch = jsonText[j];
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        try {
          return { found: true, value: JSON.parse(jsonText.slice(valStart, j + 1)) as T };
        } catch {
          return { found: false };
        }
      }
      j += 1;
    }
    return { found: false };
  }

  if (first === '[' || first === '{') {
    const end = findMatchingEnd(jsonText, valStart, first, first === '[' ? ']' : '}');
    if (end < 0) return { found: false };
    try {
      return { found: true, value: JSON.parse(jsonText.slice(valStart, end + 1)) as T };
    } catch {
      return { found: false };
    }
  }

  return { found: false };
}

export class IncrementalFlowJsonScanner {
  private buffer = '';
  private rootEmitted = false;
  private emittedBranchCount = 0;

  push(chunk: string): IncrementalFlowDelta {
    this.buffer += chunk;
    const jsonStart = this.buffer.indexOf('{');
    if (jsonStart < 0) {
      return { newBranches: [] };
    }
    const jsonText = this.buffer.slice(jsonStart);

    let rootMeta: Record<string, unknown> | undefined;
    if (!this.rootEmitted) {
      const rootTitle = parseTopLevelValue<string>(jsonText, 'rootTitle');
      const rootSummary = parseTopLevelValue<string>(jsonText, 'rootSummary');
      const conditionChips = parseTopLevelValue<unknown[]>(jsonText, 'conditionChips');
      const branchesStart = findTopLevelKeyValueStart(jsonText, 'branches');

      // Emit root as soon as rootTitle + rootSummary + conditionChips are complete (or branches array starts)
      if (
        rootTitle.found &&
        rootSummary.found &&
        (conditionChips.found || branchesStart >= 0)
      ) {
        const rootTakeaway = parseTopLevelValue<string>(jsonText, 'rootTakeaway');
        const rootDrillPrompts = parseTopLevelValue<unknown[]>(jsonText, 'rootDrillPrompts');
        const zhidaOverview = parseTopLevelValue<string>(jsonText, 'zhidaOverview');
        this.rootEmitted = true;
        rootMeta = {
          rootTitle: rootTitle.value,
          rootSummary: rootSummary.value,
          rootTakeaway: rootTakeaway.found ? rootTakeaway.value : undefined,
          rootDrillPrompts: rootDrillPrompts.found ? rootDrillPrompts.value : undefined,
          zhidaOverview: zhidaOverview.found ? zhidaOverview.value : undefined,
          conditionChips: conditionChips.found ? conditionChips.value : undefined,
        };
      }
    }

    const newBranches: Record<string, unknown>[] = [];
    const branchesValStart = findTopLevelKeyValueStart(jsonText, 'branches');
    if (branchesValStart >= 0 && jsonText[branchesValStart] === '[') {
      const completedObjects = this.extractCompletedObjectsInArray(jsonText, branchesValStart);
      if (completedObjects.length > this.emittedBranchCount) {
        for (let i = this.emittedBranchCount; i < completedObjects.length; i += 1) {
          newBranches.push(completedObjects[i]);
        }
        this.emittedBranchCount = completedObjects.length;
      }
    }

    return { rootMeta, newBranches };
  }

  getFullText(): string {
    return this.buffer;
  }

  private extractCompletedObjectsInArray(
    jsonText: string,
    arrayStartIdx: number
  ): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    let i = arrayStartIdx + 1;
    while (i < jsonText.length) {
      while (i < jsonText.length && /[\s,]/.test(jsonText[i])) i += 1;
      if (i >= jsonText.length || jsonText[i] === ']') break;
      if (jsonText[i] !== '{') break;

      const objEnd = findMatchingEnd(jsonText, i, '{', '}');
      if (objEnd < 0) break;

      try {
        const parsed = JSON.parse(jsonText.slice(i, objEnd + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.push(parsed as Record<string, unknown>);
        }
      } catch {
        // Ignore partial/malformed object; full pass will reconcile at completion
      }
      i = objEnd + 1;
    }
    return out;
  }
}
