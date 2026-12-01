import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteTask, getTasks, updateTask } from '../../../api/tasks'
import type {
  TaskResponse,
  TaskStatus,
  TaskPriority,
  UpdateTaskPayload,
} from '../../../api/tasks'
import type { ProjectDetail } from '../../../api/projects'
import { useAuth } from '../../../auth/AuthContext'
import { EmptyState } from '../../../components/ui/EmptyState'
import { ErrorState } from '../../../components/ui/ErrorState'
import { LoadingState } from '../../../components/ui/LoadingState'
import { Pagination } from '../../../components/ui/Pagination'
import { Button } from '../../../components/ui/Button'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { Select } from '../../../components/ui/Select'
import { TaskEditModal } from './TaskEditModal'
export interface TaskListTabProps {
  /** Project whose tasks are listed. */
  project: ProjectDetail
  /** Broad managers and project-level managers can manage tasks. */
  canManage: boolean
}

const PAGE_SIZE = 20

const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
]

const PRIORITY_OPTIONS: { value: TaskPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

/**
 * Project Tasks tab.
 *
 * Phase 8 (P8-FE-04): read-only list with status/priority/assignee selects
 * rendered in a disabled state. Mutation wiring (create/edit/delete/status
 * change) is added by P8-FE-05a–05d. Pagination reuses the backend's
 * `limit`/`offset` parameters only.
 */
export function TaskListTab({ project, canManage }: TaskListTabProps) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [editingTask, setEditingTask] = useState<TaskResponse | null>(null)
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [deletingTask, setDeletingTask] = useState<TaskResponse | null>(null)
  const [deletePhase, setDeletePhase] = useState<
    'confirm' | 'processing' | 'success' | 'error'
  >('confirm')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (deleteTimeoutRef.current !== null) {
        window.clearTimeout(deleteTimeoutRef.current)
      }
    }
  }, [])

  const handleDeleteClick = (task: TaskResponse) => {
    setDeletingTask(task)
    setDeletePhase('confirm')
    setDeleteError(null)
  }

  const handleDeleteCancel = () => {
    if (deletePhase === 'processing' || deletePhase === 'success') return
    setDeletingTask(null)
    setDeletePhase('confirm')
    setDeleteError(null)
  }

  const handleDeleteConfirm = async () => {
    if (!deletingTask || (deletePhase !== 'confirm' && deletePhase !== 'error')) return
    setDeletePhase('processing')
    setDeleteError(null)
    try {
      await deleteTask(deletingTask.id)
      setDeletePhase('success')
      if (deleteTimeoutRef.current !== null) {
        window.clearTimeout(deleteTimeoutRef.current)
      }
      deleteTimeoutRef.current = window.setTimeout(() => {
        deleteTimeoutRef.current = null
        const lastOnPage = tasks.length === 1 && page > 1
        if (lastOnPage) setPage(page - 1)
        setDeletingTask(null)
        setDeletePhase('confirm')
        setDeleteError(null)
        void queryClient.invalidateQueries({ queryKey: ['tasks', project.id] })
      }, 1200)
    } catch (err: unknown) {
      setDeletePhase('error')
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete the task.',
      )
    }
  }

  const updateMutation = useMutation({
    mutationFn: ({ taskId, payload }: { taskId: string; payload: UpdateTaskPayload }) =>
      updateTask(taskId, payload),
    onMutate: ({ taskId }) => {
      setPendingTaskId(taskId)
      setActionError(null)
    },
    onSuccess: () => {
      setPendingTaskId(null)
      void queryClient.invalidateQueries({ queryKey: ['tasks', project.id] })
    },
    onError: (err: unknown) => {
      setPendingTaskId(null)
      setActionError(
        err instanceof Error ? err.message : 'Unable to update the task.',
      )
    },
  })

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['tasks', project.id, page],
    queryFn: () =>
      getTasks(project.id, {
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
  })

  if (isLoading) {
    return <LoadingState message="Loading tasks..." />
  }

  if (isError) {
    return (
      <ErrorState
        message={
          error instanceof Error
            ? error.message
            : 'Unable to load tasks.'
        }
        onRetry={() => void refetch()}
      />
    )
  }

  const tasks = data?.items ?? []
  const total = data?.total ?? 0

  if (tasks.length === 0) {
    return (
      <EmptyState
        title="No tasks yet"
        description={
          canManage
            ? 'Create a task to start tracking execution work.'
            : 'No tasks have been added to this project.'
        }
      />
    )
  }

  return (
    <div className="space-y-4">
      {actionError && (
        <div
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[color-mix(in_srgb,var(--danger)_45%,transparent)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
        >
          {actionError}
        </div>
      )}
      <div
        role="region"
        aria-label="Project tasks"
        tabIndex={0}
        className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-hidden"
      >
        <table className="min-w-full divide-y divide-[var(--border)]">
          <caption className="sr-only">Project tasks</caption>
          <thead className="bg-[var(--surface-subtle)]">
            <tr>
              <th
                scope="col"
                className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
              >
                Title
              </th>
              <th
                scope="col"
                className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
              >
                Status
              </th>
              <th
                scope="col"
                className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
              >
                Priority
              </th>
              <th
                scope="col"
                className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
              >
                Assignee
              </th>
              <th
                scope="col"
                className="px-4 py-3 text-right text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
              >
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {tasks.map((task: TaskResponse) => {
              const canUpdateStatus =
                canManage || task.assignee_id === user?.id

              return (
                <tr
                  key={task.id}
                  className="hover:bg-[var(--surface-subtle)]"
                >
                  <th
                    scope="row"
                    className="px-4 py-3 text-left align-top text-xs font-bold text-[var(--ink)]"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span>{task.title}</span>
                      {task.description && (
                        <span className="text-[10px] font-normal text-[var(--ink-soft)]">
                          {task.description}
                        </span>
                      )}
                    </div>
                  </th>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <Select
                      id={`task-status-${task.id}`}
                      aria-label={`Status for ${task.title}`}
                      options={STATUS_OPTIONS}
                      value={task.status}
                      disabled={!canUpdateStatus || pendingTaskId === task.id}
                      onChange={(event) => {
                        if (!canUpdateStatus) return
                        updateMutation.mutate({
                          taskId: task.id,
                          payload: {
                            status: event.target.value as TaskStatus,
                          },
                        })
                      }}
                      className="min-w-[120px]"
                    />
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <Select
                      id={`task-priority-${task.id}`}
                      aria-label={`Priority for ${task.title}`}
                      options={PRIORITY_OPTIONS}
                      value={task.priority}
                      disabled={!canManage || pendingTaskId === task.id}
                      onChange={(event) => {
                        if (!canManage) return
                        updateMutation.mutate({
                          taskId: task.id,
                          payload: {
                            priority: event.target.value as TaskPriority,
                          },
                        })
                      }}
                      className="min-w-[110px]"
                    />
                  </td>
                  <td className="px-4 py-3 align-top text-xs whitespace-nowrap text-[var(--ink-soft)]">
                    <Select
                      id={`task-assignee-${task.id}`}
                      aria-label={`Assignee for ${task.title}`}
                      options={[
                        { value: '', label: 'Unassigned' },
                        ...(task.assignee_id
                          ? [{ value: task.assignee_id, label: task.assignee_id }]
                          : []),
                      ]}
                      value={task.assignee_id ?? ''}
                      disabled
                      className="min-w-[150px]"
                    />
                  </td>
                  <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-2">
                      {canManage && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setEditingTask(task)}
                          aria-label={`Edit ${task.title}`}
                        >
                          Edit
                        </Button>
                      )}
                      {canManage && (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleDeleteClick(task)}
                          aria-label={`Delete ${task.title}`}
                          disabled={pendingTaskId === task.id}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
      />

      <TaskEditModal
        isOpen={editingTask !== null}
        task={editingTask}
        projectId={project.id}
        onClose={() => setEditingTask(null)}
      />

      <ConfirmDialog
        isOpen={deletingTask !== null}
        title={
          deletePhase === 'success'
            ? 'Task deleted'
            : deletePhase === 'error'
              ? 'Delete failed'
              : 'Delete task'
        }
        description={
          deletePhase === 'processing'
            ? null
            : deletePhase === 'success'
              ? null
              : deletePhase === 'error'
                ? 'Please try again or cancel.'
                : deletingTask
                  ? `Delete "${deletingTask.title}"? This cannot be undone.`
                  : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
        isLoading={deletePhase === 'processing' || deletePhase === 'success'}
        error={null}
      >
        {deletePhase === 'processing' && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center gap-2 py-2"
          >
            <svg
              className="h-8 w-8 animate-spin text-[var(--primary)]"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
              />
            </svg>
            <span className="text-xs text-[var(--ink-soft)]">Deleting task...</span>
          </div>
        )}
        {deletePhase === 'success' && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center gap-2 py-2"
          >
            <svg
              className="h-8 w-8 text-[var(--success)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span className="text-xs font-bold text-[var(--success)]">
              Task deleted successfully!
            </span>
          </div>
        )}
        {deletePhase === 'error' && (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 py-2"
          >
            <svg
              className="h-8 w-8 text-[var(--danger)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
            <span className="text-xs text-[var(--danger)]">
              {deleteError ?? 'Unable to delete the task.'}
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  )
}