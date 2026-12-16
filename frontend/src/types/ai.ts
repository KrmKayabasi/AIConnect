// DTOs for AI notice, async AI requests, and AI suggestions (backend ai_assistant & account schemas).
// Field names stay in the backend's snake_case; hooks and components read them directly.

export type AIModality = 'text' | 'image' | 'video';

export type AIRequestKind = 'media_inference' | 'post_draft' | 'post_edit';

export type AIRequestStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export type AISuggestionStatus = 'pending' | 'accepted' | 'edited' | 'rejected';

export type AISuggestionDecisionStatus = 'accepted' | 'edited' | 'rejected';

export type DiffOp = 'equal' | 'insert' | 'delete';

export interface DiffSegment {
  op: DiffOp;
  text: string;
}

export interface AINoticeResponse {
  text: string;
  acknowledged_at: string | null;
}

export interface AINoticeAcknowledgement {
  acknowledged: boolean;
}

export interface AIRequestCreate {
  kind: AIRequestKind;
  prompt?: string | null;
  media_ids?: string[] | null;
  source_text?: string | null;
  source_post_id?: string | null;
  model_id?: string | null;
  provider?: string | null;
}

export interface AIRequestResponse {
  id: string;
  kind: AIRequestKind;
  status: AIRequestStatus;
  created_at: string;
  completed_at: string | null;
  error_code: string | null;
  error_detail: string | null;
  suggestion_ids: string[];
}

export interface AIRequestStatusUpdate {
  status: 'cancelled';
}

export interface AISuggestionResponse {
  id: string;
  request_id: string;
  kind: AIRequestKind;
  content: string;
  status: AISuggestionStatus;
  created_at: string;
  decided_at: string | null;
  resulting_post_id: string | null;
  source_post_id: string | null;
  ai_generated: true;
  source_text: string | null;
  diff: DiffSegment[] | null;
}

export interface AISuggestionDecision {
  status: AISuggestionDecisionStatus;
  content?: string | null;
}

export interface ListAIRequestsParams {
  status?: AIRequestStatus | null;
  kind?: AIRequestKind | null;
  cursor?: string | null;
  limit?: number;
}

export interface ListAISuggestionsParams {
  status?: AISuggestionStatus;
  request_id?: string | null;
  for_post_id?: string | null;
  for_new_post?: boolean;
  cursor?: string | null;
  limit?: number;
}
