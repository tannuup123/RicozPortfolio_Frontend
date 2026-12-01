import { apiFetch } from './client'
import { parseApiError } from './errors'

/**
 * Milestone API module for RicozPortfolio.
 *
 * Phase 8 (P8-FE-02): typed boundary for the Milestone endpoints verified in
 * `Doc/backend-frontend-integration-reference.md` §5.10 and §6.7.
 *
 * Backend contract (verified):
 *   GET    /api/v1/projects/{project_id}/milestones      -> MilestoneListResponse
 *   POST   /api/v1/projects/{project_id}/milestones      -> MilestoneResponse (201)
 *   GET    /api/v1/milestones/{milestone_id}            -> MilestoneResponse
 *   PATCH  /api/v1/milestones/{milestone_id}            -> MilestoneResponse
 *   DELETE /api/v1/milestones/{milestone_id}            -> 204 (no body)
 *
 * All bodies are JSON. Query params are URL-encoded and omitted when undefined.
 */

// ---------------------------------------------------------------------------
// Types (verified against backend §6.7)
// ---------------------------------------------------------------------------

export type MilestoneStatus = 'pending' | 'achieved' | 'missed'

export interface MilestoneResponse {
  id: string
  project_id: string
  title: string
  description: string | null
  due_date: string | null
  status: MilestoneStatus
  created_at: string
  updated_at: string
}

export interface MilestoneListResponse {
  items: MilestoneResponse[]
  total: number
}

export interface GetMilestonesParams {
  status?: MilestoneStatus
  limit?: number
  offset?: number
}

export interface CreateMilestonePayload {
  title: string
  description?: string | null
  due_date?: string | null
  status?: MilestoneStatus
}

export interface UpdateMilestonePayload {
  title?: string
  description?: string | null
  due_date?: string | null
  status?: MilestoneStatus
}

// ---------------------------------------------------------------------------
// API functions
// ---------------------------------------------------------------------------

export async function getMilestones(
  projectId: string,
  params?: GetMilestonesParams,
): Promise<MilestoneListResponse> {
  const query = new URLSearchParams()
  if (params?.status !== undefined) query.set('status', params.status)
  if (params?.limit !== undefined) query.set('limit', params.limit.toString())
  if (params?.offset !== undefined) query.set('offset', params.offset.toString())

  const queryString = query.toString() ? `?${query.toString()}` : ''
  const res = await apiFetch(`/projects/${projectId}/milestones${queryString}`)

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<MilestoneListResponse>
}

export async function getMilestone(milestoneId: string): Promise<MilestoneResponse> {
  const res = await apiFetch(`/milestones/${milestoneId}`)

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<MilestoneResponse>
}

export async function createMilestone(
  projectId: string,
  data: CreateMilestonePayload,
): Promise<MilestoneResponse> {
  const res = await apiFetch(`/projects/${projectId}/milestones`, {
    method: 'POST',
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<MilestoneResponse>
}

export async function updateMilestone(
  milestoneId: string,
  data: UpdateMilestonePayload,
): Promise<MilestoneResponse> {
  const res = await apiFetch(`/milestones/${milestoneId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<MilestoneResponse>
}

export async function deleteMilestone(milestoneId: string): Promise<void> {
  const res = await apiFetch(`/milestones/${milestoneId}`, {
    method: 'DELETE',
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  // Backend returns 204 with no body — do not attempt JSON parsing.
  return
}