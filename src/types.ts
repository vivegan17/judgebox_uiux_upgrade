export interface User {
  username: string;
  is_admin: boolean;
  role?: 'admin' | 'user';
}

export interface AppConfig {
  signup_code_required: boolean;
  sandbox?: string;
  memory_cap_mb?: number;
}

export interface ProblemSummary {
  slug: string;
  title: string;
  is_public: boolean;
  time_limit_ms: number;
  memory_limit_mb: number;
  checker: string;
  solved?: boolean;
  tests_count?: number;
}

export interface SampleCase {
  input: string;
  expected_output: string;
}

export interface ProblemDetail extends ProblemSummary {
  statement: string;
  samples: SampleCase[];
}

export interface Submission {
  id: number;
  language: string;
  status: string;
  verdict: string;
  time_ms: number;
  memory_kb: number;
  contest_slug?: string;
  problem_slug?: string;
  created_at: string;
  code?: string;
  username?: string;
  error_message?: string;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  time_ms: number;
  memory_kb: number;
  exit_code: number;
  verdict?: string;
}

export interface ContestSummary {
  slug: string;
  title: string;
  description?: string;
  starts_at: string;
  ends_at: string;
  state: 'running' | 'upcoming' | 'ended';
  problems?: Array<{ letter: string; slug: string }>;
}

export interface ContestProblemItem {
  letter: string;
  slug: string;
  title: string;
  solved: boolean;
  tries: number;
}

export interface LeaderboardRow {
  username: string;
  solved: number;
  penalty: number;
  problems: Record<string, { solved: boolean; wrong: number; time: number }>;
}

export interface ContestDetail extends ContestSummary {
  problems: ContestProblemItem[];
  leaderboard: LeaderboardRow[];
}

export interface TestCase {
  id: number;
  is_sample: boolean;
  input: string;
  expected_output: string;
}

export interface AdminOverview {
  users_count: number;
  problems_count: number;
  contests_count: number;
  submissions_count: number;
  users: Array<{
    username: string;
    role: 'admin' | 'user';
    submissions_count: number;
    solved_count: number;
  }>;
}

export interface HelperMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface HelperContext {
  title?: string;
  slug?: string;
  statement?: string;
  language?: string;
  code?: string;
  lastVerdict?: string;
  errorMessage?: string;
}
