import { HelperContext } from '../types';

// Every common question is strictly 7 words or fewer
export const COMMON_QUESTIONS: string[] = [
  'Explain two pointers with example',
  'When to use a hash map?',
  'How does binary search work?',
  'Fix my time limit exceeded error',
  'Explain sliding window pattern simply',
  'Difference between BFS and DFS?',
  'Give a hint without full code',
  'Check edge cases in my code',
  'Analyze time and space complexity',
  'How to reverse a string fast?',
  'When to use dynamic programming?',
  'Explain recursion base case clearly',
  'Spot bugs in my current solution',
  'Show optimal approach for Two Sum',
  'Explain prefix sums in one minute',
  'How does a min heap work?',
  'Greedy versus DP: key difference?',
  'When to use union find?',
];

export const LOCAL_ANSWERS: Record<string, string> = {
  'Explain two pointers with example': [
    'Use **two pointers** to scan a sorted array or sequence from two positions at once, turning `O(n^2)` nested loops into `O(n)` time and `O(1)` extra space.',
    '',
    'Two common setups:',
    '- **Opposite ends**: start `l = 0`, `r = n - 1` (great for target pair sum on sorted arrays or palindrome checks).',
    '- **Fast & slow**: both start at `0`, moving at different speeds (great for removing duplicates in-place or cycle detection).',
    '',
    'Example — sorted pair sum equal to `target`:',
    '```js',
    'function pairSum(nums, target) {',
    '  let l = 0, r = nums.length - 1;',
    '  while (l < r) {',
    '    const sum = nums[l] + nums[r];',
    '    if (sum === target) return [l, r];',
    '    if (sum < target) l++;',
    '    else r--;',
    '  }',
    '  return [-1, -1];',
    '}',
    '```',
  ].join('\n'),

  'When to use a hash map?': [
    'Reach for a **hash map** whenever you need instant `O(1)` average lookup, counting, or grouping by key.',
    '',
    'Strong signals in a problem:',
    '- Finding a complement (`target - x`) in unsorted input like Two Sum.',
    '- Counting frequencies (anagrams, majority element, duplicates).',
    '- Storing first/last index seen for each value or prefix sum.',
    '- Replacing an inner search loop with a single pass.',
    '',
    'Tradeoff: `O(n)` extra memory. Avoid when keys need sorted order (use a sorted array or balanced tree instead).',
    '```py',
    'seen = {}',
    'for i, x in enumerate(nums):',
    '    if target - x in seen:',
    '        print(seen[target - x], i)',
    '        break',
    '    seen[x] = i',
    '```',
  ].join('\n'),

  'How does binary search work?': [
    '**Binary search** finds a target or boundary in `O(log n)` time by halving a monotonic search space every step.',
    '',
    'Key invariant: the answer always stays inside `[lo, hi]`.',
    '- Compute `mid = lo + Math.floor((hi - lo) / 2)` to avoid integer overflow.',
    '- If `nums[mid] === target`, return `mid`.',
    '- If `nums[mid] < target`, move `lo = mid + 1`; otherwise move `hi = mid - 1`.',
    '',
    'Use binary search on **sorted arrays** or on the **answer value** whenever a check function transitions cleanly from `false` to `true`.',
    '```js',
    'function binarySearch(nums, target) {',
    '  let lo = 0, hi = nums.length - 1;',
    '  while (lo <= hi) {',
    '    const mid = lo + ((hi - lo) >> 1);',
    '    if (nums[mid] === target) return mid;',
    '    if (nums[mid] < target) lo = mid + 1;',
    '    else hi = mid - 1;',
    '  }',
    '  return -1;',
    '}',
    '```',
  ].join('\n'),

  'Fix my time limit exceeded error': [
    '**Time Limit Exceeded (TLE)** means your algorithm does too many operations or hits an infinite loop.',
    '',
    'Checklist to fix TLE fast:',
    '1. Check constraints: for `n <= 1e5`, aim for `O(n)` or `O(n log n)`, not `O(n^2)`.',
    '2. Replace inner scans with a **hash map**, **prefix sum**, **two pointers**, or **binary search**.',
    '3. Verify loop conditions always progress toward termination (`while (lo < hi)` or `l++` / `r--`).',
    '4. Speed up I/O: use `sys.stdin.read().split()` in Python, `ios::sync_with_stdio(false); cin.tie(nullptr);` in C++, and avoid calling `console.log` inside huge loops (join lines once).',
    '5. In recursion/DP, memoize repeated subproblems.',
  ].join('\n'),

  'Explain sliding window pattern simply': [
    'A **sliding window** tracks a contiguous subarray or substring `[l, r]` without recomputing from scratch each step.',
    '',
    'Two flavors:',
    '- **Fixed size `k`**: add `nums[r]`, remove `nums[r - k]`, update answer (`O(n)`).',
    '- **Variable size**: expand `r` to include elements, shrink `l` in a `while` loop until the constraint holds again.',
    '',
    'Example — longest subarray with sum `<= K` (non-negative numbers):',
    '```js',
    'let l = 0, sum = 0, best = 0;',
    'for (let r = 0; r < nums.length; r++) {',
    '  sum += nums[r];',
    '  while (sum > K) sum -= nums[l++];',
    '  best = Math.max(best, r - l + 1);',
    '}',
    '```',
    'Note: negative numbers break monotonic shrinking — use a prefix sum + hash map instead.',
  ].join('\n'),

  'Difference between BFS and DFS?': [
    '**BFS** explores level by level using a **queue**; **DFS** explores one branch to its end using a **stack** (or recursion).',
    '',
    '| Feature | BFS | DFS |',
    '|---|---|---|',
    '| Data structure | Queue (FIFO) | Stack / Recursion (LIFO) |',
    '| Shortest path (unweighted) | Guaranteed | Not guaranteed |',
    '| Memory | `O(width)` of level | `O(depth)` of path |',
    '| Best for | Shortest steps, level order | Cycles, topo sort, connected parts, backtracking |',
    '',
    'Tip: in deep graphs/trees, prefer iterative DFS to prevent stack overflow. Both run in `O(V + E)` time.',
  ].join('\n'),

  'Give a hint without full code': [
    'Start by breaking the problem down without jumping straight to syntax:',
    '1. Write down the exact input format and output format on one small example.',
    '2. State the simplest brute-force idea and its time complexity.',
    '3. Ask what repeated work the brute force does — that repeated work usually points to a **hash map**, **prefix sum**, **two pointers**, or **DP state**.',
    '4. Check boundary values (`0`, `1`, negatives, duplicates, empty line) before writing code.',
    '',
    'Open any problem and ask again with the problem attached for a tailored hint.',
  ].join('\n'),

  'Check edge cases in my code': [
    'Run through this edge-case checklist before submitting:',
    '- **Size extremes**: `n = 0`, `n = 1`, `n = 2`, or maximum `n`.',
    '- **Values**: negative numbers, all zeros, all duplicates, already sorted, reverse sorted.',
    '- **Overflow**: in C++/C, `A + B` up to `2e9` fits `int`, but sums/products past `2e9` need `long long`.',
    '- **Strings**: leading/trailing newlines (`trim()`), empty string, single character, spaces inside the line.',
    '- **Indices**: 0-based vs 1-based output, off-by-one `<` vs `<=` bounds.',
    '- **Precision**: for decimal checkers (`±1e-6`), avoid premature rounding.',
  ].join('\n'),

  'Analyze time and space complexity': [
    'Measure growth as input size `n` increases, dropping constants and lower-order terms:',
    '- **Single loop** over `n`: `O(n)` time.',
    '- **Two nested loops** over `n`: `O(n^2)` time.',
    '- **Halving each step** (binary search): `O(log n)` time.',
    '- **Sorting**: `O(n log n)` time.',
    '- **Hash map / array of size `n`**: `O(n)` extra space.',
    '- **Recursion**: space equals max call-stack depth (e.g. `O(log n)` balanced, `O(n)` skewed).',
    '',
    'Rule of thumb for 1000 ms judge limits: up to `~1e7–1e8` simple ops in C++/C, `~1e6–1e7` in JS/Python.',
  ].join('\n'),

  'How to reverse a string fast?': [
    'Reversing a string takes `O(n)` time and `O(n)` space (or `O(1)` in-place in C++/C):',
    '',
    '- **JavaScript**: `s.split("").reverse().join("")` (strip trailing newline with `trimEnd()` or `replace(/\\r?\\n$/, "")`).',
    '- **Python**: `print(sys.stdin.readline().rstrip("\\r\\n")[::-1])`',
    '- **C++**: `std::reverse(s.begin(), s.end());`',
    '- **C**: swap `s[l]` and `s[r]` with two pointers while `l < r`.',
    '',
    'Watch out for `\\r\\n` line endings — always strip only line breaks if internal spaces must be preserved.',
  ].join('\n'),

  'When to use dynamic programming?': [
    'Use **dynamic programming (DP)** when a problem has both:',
    '1. **Optimal substructure**: the best answer builds from optimal answers to smaller subproblems.',
    '2. **Overlapping subproblems**: plain recursion solves the exact same state repeatedly.',
    '',
    'Common cues: "count the ways", "minimum/maximum cost", "longest subsequence", or choices at each index that depend on previous choices.',
    '',
    '4-step recipe:',
    '- Define `dp[state]` in one clear sentence.',
    '- Write the transition from smaller states.',
    '- Set base cases (`dp[0]`).',
    '- Iterate in topological order (or memoize top-down).',
  ].join('\n'),

  'Explain recursion base case clearly': [
    'A **base case** is the smallest input whose answer you know directly without making another recursive call.',
    '',
    'Without a reachable base case, recursion never stops and triggers a **stack overflow (Runtime Error)**.',
    '',
    'Always verify two things:',
    '1. Every recursive call moves strictly closer to the base case (e.g. `n - 1`, `lo > hi`, `node === null`).',
    '2. Invalid or empty boundaries return safely before indexing arrays or accessing children.',
    '```js',
    'function fact(n) {',
    '  if (n <= 1) return 1;      // base case',
    '  return n * fact(n - 1);    // smaller subproblem',
    '}',
    '```',
  ].join('\n'),

  'Spot bugs in my current solution': [
    'Quick bug-hunting pass on typical judge failures:',
    '- **Wrong parsing**: check whether input is on one line or multiple lines (`split(/\\s+/)` handles whitespace cleanly).',
    '- **String vs number**: in JS, `"2" + "3"` is `"23"` — convert with `Number(...)` or `BigInt(...)`.',
    '- **Unintended sorting**: JS `arr.sort()` sorts alphabetically! Always pass `(a, b) => a - b`.',
    '- **Off-by-one**: double-check `< n` vs `<= n` and 0-based vs 1-based output indices.',
    '- **Stale state**: reset counters/visited flags between test cases if reading multiple cases.',
    '',
    'Keep a problem open in the editor so Helper can inspect your actual code and latest verdict.',
  ].join('\n'),

  'Show optimal approach for Two Sum': [
    'Use a **hash map** storing `value -> index` to solve Two Sum in `O(n)` time and `O(n)` space:',
    '1. Read `n`, `target`, and the array `nums`.',
    '2. For each index `i`, compute `need = target - nums[i]`.',
    '3. If `need` is already in `map`, print `map.get(need)` and `i`, then stop.',
    '4. Otherwise insert `nums[i] -> i` (checking **before** inserting ensures you never reuse index `i`).',
    '```js',
    'const map = new Map();',
    'for (let i = 0; i < n; i++) {',
    '  const need = target - nums[i];',
    '  if (map.has(need)) {',
    '    console.log(`${map.get(need)} ${i}`);',
    '    return;',
    '  }',
    '  map.set(nums[i], i);',
    '}',
    '```',
  ].join('\n'),

  'Explain prefix sums in one minute': [
    'A **prefix sum** array precomputes cumulative totals so any subarray sum query runs in `O(1)` time.',
    '',
    'Build in `O(n)` with a leading zero:',
    '- `pref[0] = 0`',
    '- `pref[i + 1] = pref[i] + nums[i]`',
    '',
    'Sum of subarray `[l, r]` (inclusive, 0-based):',
    '`sum(l, r) = pref[r + 1] - pref[l]`',
    '',
    'Example: `nums = [2, 5, 1, 4]` -> `pref = [0, 2, 7, 8, 12]`. Sum `[1, 3]` = `pref[4] - pref[1] = 12 - 2 = 10`.',
    'Tip: combine prefix sums with a hash map to count subarrays equal to `K` in `O(n)` even with negative numbers.',
  ].join('\n'),

  'How does a min heap work?': [
    'A **min heap** is a complete binary tree where every parent is `<=` its children, so the minimum element is always at the root.',
    '',
    'Operations:',
    '- **Peek min**: `O(1)`',
    '- **Push**: append at end, bubble up in `O(log n)`',
    '- **Pop min**: swap root with last element, remove last, sift down in `O(log n)`',
    '',
    'Use it for: top-K elements, merging K sorted lists, Dijkstra shortest paths, and scheduling by earliest deadline.',
    'Language helpers: Python `heapq`, C++ `priority_queue<int, vector<int>, greater<int>>`.',
  ].join('\n'),

  'Greedy versus DP: key difference?': [
    '**Greedy** commits to the locally best choice immediately and never reconsiders. **DP** evaluates all valid sub-choices and keeps the globally optimal result.',
    '',
    '- **Greedy** is faster (`O(n)` or `O(n log n)`) and uses `O(1)`–`O(n)` space, **but** only works when you can prove the exchange argument holds.',
    '- **DP** is slightly heavier, **but** stays exact when a locally tempting pick hurts future options (e.g. coin change with `[1, 3, 4]` making `6`: greedy picks `4+1+1`, DP picks `3+3`).',
    '',
    'Quick test: try to build a tiny counterexample against your greedy rule. If you find one, switch to DP.',
  ].join('\n'),

  'When to use union find?': [
    'Use **Union-Find (Disjoint Set Union / DSU)** to dynamically merge groups and check whether two nodes share the same component in near-`O(1)` amortized time (`O(alpha(n))`).',
    '',
    'Best for:',
    '- Connected components as edges arrive one by one.',
    '- Detecting cycles in undirected graphs.',
    '- Kruskal’s Minimum Spanning Tree algorithm.',
    '- Grouping equivalent items (accounts merge, friend circles).',
    '',
    'Always include both optimizations: **path compression** in `find(x)` and **union by size/rank** in `union(a, b)`.',
    '```py',
    'def find(x):',
    '    while parent[x] != x:',
    '        parent[x] = parent[parent[x]]',
    '        x = parent[x]',
    '    return x',
    '```',
  ].join('\n'),
};

function normalizeQuestion(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

const NORMALIZED_ANSWERS = new Map<string, string>(
  Object.entries(LOCAL_ANSWERS).map(([k, v]) => [normalizeQuestion(k), v])
);

function inspectCodeIssues(code: string, language: string): string[] {
  const issues: string[] = [];
  if (!code.trim()) {
    issues.push('Your editor is currently empty — write or paste a draft solution first.');
    return issues;
  }
  if (language === 'javascript') {
    if (/\.sort\(\s*\)/.test(code)) {
      issues.push('`Array.sort()` without a comparator sorts as strings! Use `.sort((a, b) => a - b)` for numbers.');
    }
    if (/readFileSync\(0/.test(code) && !/trim|replace/.test(code)) {
      issues.push('Strip trailing newlines with `.trim()` (or `.replace(/\\r?\\n$/, "")` for string problems) after `readFileSync(0, "utf-8")`.');
    }
    if (/for\s*\([\s\S]*for\s*\(/.test(code)) {
      issues.push('Detected nested loops — verify whether constraints could cause `O(n^2)` TLE.');
    }
    if (!/console\.log|process\.stdout\.write/.test(code)) {
      issues.push('No output statement found (`console.log` / `process.stdout.write`).');
    }
  } else if (language === 'python') {
    if (/input\(\)/.test(code) && /for\s+/.test(code)) {
      issues.push('Calling `input()` inside a loop can be slow; prefer `sys.stdin.read().split()`.');
    }
    if (!/print\(|sys\.stdout\.write/.test(code)) {
      issues.push('No output statement found (`print` / `sys.stdout.write`).');
    }
    if (/for\s+[\s\S]*for\s+/.test(code)) {
      issues.push('Detected nested loops — check if a dict/set can lower this to `O(n)`.');
    }
  } else if (language === 'cpp') {
    if (/endl/.test(code)) {
      issues.push('Prefer `\'\\n\'` over `endl` inside loops so output is not flushed every line.');
    }
    if (/int\s+/.test(code) && /\*\s*/.test(code) && !/long long|int64_t/.test(code)) {
      issues.push('Watch for 32-bit `int` overflow when multiplying or summing large values — use `long long`.');
    }
    if (!/cout|printf/.test(code)) {
      issues.push('No output statement found (`cout` / `printf`).');
    }
  } else if (language === 'c') {
    if (/gets\s*\(/.test(code)) {
      issues.push('Avoid `gets()` (removed in C11/C17); use `fgets()` instead.');
    }
    if (!/printf|puts|putchar/.test(code)) {
      issues.push('No output statement found (`printf` / `puts`).');
    }
  }
  return issues;
}

function problemSpecificHint(ctx: HelperContext): string | null {
  if (!ctx.title && !ctx.statement) return null;
  const label = ctx.title ? `**${ctx.title}**` : 'this problem';
  return [
    `**Approach outline for ${label}**:`,
    '1. Read the input/output format carefully and trace one small sample by hand.',
    '2. Identify the brute-force complexity first, then eliminate repeated work with a hash map, two pointers, prefix sum, binary search, or DP.',
    '3. Verify boundary cases (`0`, `1`, negatives, duplicates, empty lines) and integer overflow before submitting.',
  ].join('\n');
}

function answerForVerdict(verdictLabel: string, ctx?: HelperContext | null): string {
  const v = verdictLabel.toLowerCase();
  const lang = ctx?.language || 'javascript';
  const codeNotes = ctx?.code ? inspectCodeIssues(ctx.code, lang) : [];
  const errLine = ctx?.errorMessage ? `\n\nJudge detail:\n\`\`\`\n${ctx.errorMessage.trim()}\n\`\`\`` : '';
  const codeSection = codeNotes.length
    ? `\n\nChecks on your current ${lang} code:\n${codeNotes.map((n) => `- ${n}`).join('\n')}`
    : '';

  if (v.includes('compilation') || v.includes('compile') || /\bce\b/.test(v)) {
    return [
      '**Fixing Compilation Error (CE)**:',
      '- Read the **first** compiler error line first — later errors are often cascade effects.',
      '- Check missing semicolons, unmatched braces/parentheses, undeclared variables, and required headers (`#include <bits/stdc++.h>` / `<stdio.h>`).',
      '- Verify you selected the right language (`C++17`, `C17`, `Python 3`, or `JavaScript`).',
      errLine,
      codeSection,
    ].filter(Boolean).join('\n');
  }
  if (v.includes('time limit') || /\btle\b/.test(v)) {
    return [LOCAL_ANSWERS['Fix my time limit exceeded error'], errLine, codeSection].filter(Boolean).join('\n');
  }
  if (v.includes('runtime') || /\bre\b/.test(v)) {
    return [
      '**Fixing Runtime Error (RE)**:',
      '- Check array bounds (accessing `arr[n]` or negative indices).',
      '- Guard against division/modulo by zero and null/undefined access.',
      '- Check recursion depth (ensure base case is always reached).',
      '- In JavaScript, verify you use CommonJS `require("fs")` cleanly without syntax errors.',
      errLine,
      codeSection,
    ].filter(Boolean).join('\n');
  }
  if (v.includes('wrong answer') || /\bwa\b/.test(v)) {
    const hint = ctx ? problemSpecificHint(ctx) : null;
    return [
      '**Fixing Wrong Answer (WA)**:',
      '- Compare your output against the sample line-by-line (extra spaces, missing spaces, or debug logs fail exact checks).',
      '- Test tricky cases in **Custom input**: negative values, duplicates, `n = 1`, and unsorted inputs.',
      '- Re-read whether indices should be 0-based or 1-based.',
      errLine,
      codeSection,
      hint ? `\n\n${hint}` : '',
    ].filter(Boolean).join('\n');
  }
  return `${LOCAL_ANSWERS['Spot bugs in my current solution']}${errLine}${codeSection}`;
}

export function answerLocally(question: string, context?: HelperContext | null): string {
  const norm = normalizeQuestion(question);
  if (!norm) {
    return 'Ask any DSA, debugging, complexity, or JudgeBox question — or pick a quick question above.';
  }

  // 1. Exact preloaded answer for all 18 common questions
  const exact = NORMALIZED_ANSWERS.get(norm);
  if (exact) {
    if (norm === 'fix my time limit exceeded error' && context?.code) {
      const notes = inspectCodeIssues(context.code, context.language || 'javascript');
      const errBlock = context.errorMessage ? `\n\nJudge detail:\n\`\`\`\n${context.errorMessage.trim()}\n\`\`\`` : '';
      return notes.length
        ? `${exact}${errBlock}\n\nChecks on your ${context.language || 'code'}:\n${notes.map((n) => `- ${n}`).join('\n')}`
        : `${exact}${errBlock}`;
    }
    if (norm === 'give a hint without full code' && context?.title) {
      const specific = problemSpecificHint(context);
      if (specific) return specific;
    }
    if ((norm === 'check edge cases in my code' || norm === 'spot bugs in my current solution') && context?.code) {
      const notes = inspectCodeIssues(context.code, context.language || 'javascript');
      const errBlock = context.errorMessage ? `\n\nLast verdict (${context.lastVerdict || 'Error'}):\n\`\`\`\n${context.errorMessage.trim()}\n\`\`\`` : '';
      const base = exact;
      return notes.length
        ? `${base}${errBlock}\n\nQuick scan of your ${context.language || 'code'}:\n${notes.map((n) => `- ${n}`).join('\n')}`
        : `${base}${errBlock}`;
    }
    return exact;
  }

  // 2. Verdict / error fix prompts (including ProblemsView "Ask Helper" button)
  if (/fix my|wrong answer|time limit|runtime error|compilation error|compile error|\b(tle|mle|wa|re|ce)\b/.test(norm)) {
    return answerForVerdict(norm, context);
  }

  // 3. Problem-specific hints / approaches
  if (context && /hint|approach|how to solve|help me solve|clue|stuck/.test(norm)) {
    const specific = problemSpecificHint(context);
    if (specific) return specific;
  }

  // 4. Smart keyword routing across DSA & JudgeBox topics
  if (/two pointer/.test(norm)) return LOCAL_ANSWERS['Explain two pointers with example'];
  if (/hash|dict|dictionary|\bmap\b|frequency/.test(norm)) return LOCAL_ANSWERS['When to use a hash map?'];
  if (/binary search|bisect|lower.?bound|upper.?bound/.test(norm)) return LOCAL_ANSWERS['How does binary search work?'];
  if (/sliding window/.test(norm)) return LOCAL_ANSWERS['Explain sliding window pattern simply'];
  if (/\bbfs\b|\bdfs\b|breadth|depth.?first|graph traversal/.test(norm)) return LOCAL_ANSWERS['Difference between BFS and DFS?'];
  if (/reverse.*string|palindrome/.test(norm)) return LOCAL_ANSWERS['How to reverse a string fast?'];
  if (/prefix sum|cumulative sum|range sum/.test(norm)) return LOCAL_ANSWERS['Explain prefix sums in one minute'];
  if (/heap|priority queue|top.?k/.test(norm)) return LOCAL_ANSWERS['How does a min heap work?'];
  if (/greedy.*dp|dp.*greedy|greedy vs|versus dp/.test(norm)) return LOCAL_ANSWERS['Greedy versus DP: key difference?'];
  if (/union find|disjoint set|\bdsu\b|kruskal/.test(norm)) return LOCAL_ANSWERS['When to use union find?'];
  if (/dynamic programming|\bdp\b|memoiz|tabulation|knapsack/.test(norm)) return LOCAL_ANSWERS['When to use dynamic programming?'];
  if (/recursion|recursive|base case|stack overflow/.test(norm)) return LOCAL_ANSWERS['Explain recursion base case clearly'];
  if (/edge case|corner case|boundary/.test(norm)) return LOCAL_ANSWERS['Check edge cases in my code'];
  if (/complexity|big.?o|o\(n/.test(norm)) return LOCAL_ANSWERS['Analyze time and space complexity'];
  if (/bug|debug|spot|wrong|issue|error/.test(norm)) return answerForVerdict(context?.lastVerdict || norm, context);

  if (/sort|quicksort|mergesort/.test(norm)) {
    return [
      '**Sorting quick guide**:',
      '- Most built-ins run in `O(n log n)` (Timsort in Python, Introsort/PDQSort in C++).',
      '- In JavaScript, always pass a numeric comparator: `arr.sort((a, b) => a - b)`.',
      '- Use **counting sort** (`O(n + k)`) when integer values fall in a small known range.',
    ].join('\n');
  }
  if (/stack|queue|monotonic/.test(norm)) {
    return [
      '**Stack vs Queue**:',
      '- **Stack (LIFO)**: matching brackets, undo history, DFS, monotonic next-greater element.',
      '- **Queue (FIFO)**: BFS shortest paths, task scheduling, sliding window max with a **deque**.',
      '- Both offer `O(1)` amortized push/pop.',
    ].join('\n');
  }
  if (/greedy/.test(norm)) {
    return LOCAL_ANSWERS['Greedy versus DP: key difference?'];
  }
  if (/language|c\+\+|python|javascript|node|gcc|g\+\+|shortcut|submit|run|contest|bookmark|note/.test(norm)) {
    return [
      '**JudgeBox quick reference**:',
      '- **Supported languages**: C++17 (`g++`), C17 (`gcc`), Python 3 (`python3`), JavaScript (`node`).',
      '- **Shortcuts**: `Ctrl/Cmd + Enter` runs custom input; `Ctrl/Cmd + Shift + Enter` submits.',
      '- **Contests**: live standings rank by problems solved, then penalty time (`+20 min` per wrong try before AC).',
      '- **Bookmarks & Notes**: save problems with the bookmark icon and keep per-problem notes under the statement.',
    ].join('\n');
  }

  // 5. Helpful context-aware fallback
  const ctxNotes: string[] = [];
  if (context?.title) {
    const specific = problemSpecificHint(context);
    if (specific) ctxNotes.push(specific);
    else ctxNotes.push(`Active problem: **${context.title}**.`);
  }
  if (context?.lastVerdict && context.lastVerdict !== 'Accepted') {
    ctxNotes.push(`Latest verdict: **${context.lastVerdict}** — ask \`Fix my ${context.lastVerdict} error\` for targeted debugging.`);
  }
  if (context?.code) {
    const issues = inspectCodeIssues(context.code, context.language || 'javascript');
    if (issues.length) {
      ctxNotes.push(`Code scan:\n${issues.map((i) => `- ${i}`).join('\n')}`);
    }
  }

  const baseFallback = [
    'Here is how I can help right away:',
    '- Ask for **hints**, **edge cases**, **complexity**, or **bug checks** on your active problem.',
    '- Ask about core patterns: **two pointers**, **hash maps**, **binary search**, **sliding window**, **prefix sums**, **BFS/DFS**, **heaps**, **greedy**, **DP**, or **union find**.',
    '- Hit **Shuffle** below to explore preloaded questions with instant answers.',
  ].join('\n');

  return ctxNotes.length ? `${ctxNotes.join('\n\n')}\n\n${baseFallback}` : baseFallback;
}
