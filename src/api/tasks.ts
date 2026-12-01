import { apiFetch } from './client'
import { parseApiError } from './errors'

/**
 * Task API module for RicozPortfolio.
 *
 * Phase 8 (P8-FE-01): typed boundary for the Task endpoints verified in
 * `Doc/backend-frontend-integration-reference.md` §5.9 and §6.6.
 *
 * Backend contract (verified):
 *   GET    /api/v1/projects/{project_id}/tasks          -> TaskListResponse
 *   POST   /api/v1/projects/{project_id}/tasks          -> TaskResponse (201)
 *   GET    /api/v1/tasks/{task_id}                      -> TaskResponse
 *   PATCH  /api/v1/tasks/{task_id}                      -> TaskResponse
 *   DELETE /api/v1/tasks/{task_id}                      -> 204 (no body)
 *
 * All bodies are JSON. Query params are URL-encoded and omitted when undefined.
 */

// ---------------------------------------------------------------------------
// Types (verified against backend §6.6)
// ---------------------------------------------------------------------------

export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high'

export interface TaskResponse {
  id: string
  project_id: string
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  assignee_id: string | null
  created_at: string
  updated_at: string
}

export interface TaskListResponse {
  items: TaskResponse[]
  total: number
}

export interface GetTasksParams {
  status?: TaskStatus
  priority?: TaskPriority
  assignee_id?: string
  limit?: number
  offset?: number
}

export interface CreateTaskPayload {
  title: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  assignee_id?: string | null
}

export interface UpdateTaskPayload {
  title?: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  assignee_id?: string | null
}

// ---------------------------------------------------------------------------
// API functions
// ---------------------------------------------------------------------------

export async function getTasks(
  projectId: string,
  params?: GetTasksParams,
): Promise<TaskListResponse> {
  const query = new URLSearchParams()
  if (params?.status !== undefined) query.set('status', params.status)
  if (params?.priority !== undefined) query.set('priority', params.priority)
  if (params?.assignee_id !== undefined) query.set('assignee_id', params.assignee_id)
  if (params?.limit !== undefined) query.set('limit', params.limit.toString())
  if (params?.offset !== undefined) query.set('offset', params.offset.toString())

  const queryString = query.toString() ? `?${query.toString()}` : ''
  const res = await apiFetch(`/projects/${projectId}/tasks${queryString}`)

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<TaskListResponse>
}

export async function getTask(taskId: string): Promise<TaskResponse> {
  const res = await apiFetch(`/tasks/${taskId}`)

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<TaskResponse>
}

export async function createTask(
  projectId: string,
  data: CreateTaskPayload,
): Promise<TaskResponse> {
  const res = await apiFetch(`/projects/${projectId}/tasks`, {
    method: 'POST',
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<TaskResponse>
}

export async function updateTask(
  taskId: string,
  data: UpdateTaskPayload,
): Promise<TaskResponse> {
  const res = await apiFetch(`/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  return res.json() as Promise<TaskResponse>
}

export async function deleteTask(taskId: string): Promise<void> {
  const res = await apiFetch(`/tasks/${taskId}`, {
    method: 'DELETE',
  })

  if (!res.ok) {
    throw await parseApiError(res)
  }

  // Backend returns 204 with no body — do not attempt JSON parsing.
  return
}