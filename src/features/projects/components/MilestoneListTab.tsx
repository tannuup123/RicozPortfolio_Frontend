import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MilestoneCreateFormModal } from './MilestoneCreateFormModal'
import { deleteMilestone, getMilestones, updateMilestone } from '../../../api/milestones'
import type { MilestoneResponse, MilestoneStatus } from '../../../api/milestones'
import type { ProjectDetail } from '../../../api/projects'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { MilestoneEditModal } from './MilestoneEditModal'
import { EmptyState } from '../../../components/ui/EmptyState'
import { ErrorState } from '../../../components/ui/ErrorState'
import { LoadingState } from '../../../components/ui/LoadingState'
import { Pagination } from '../../../components/ui/Pagination'
import { Select } from '../../../components/ui/Select'

export interface MilestoneListTabProps {
  /** Project whose milestones are listed. */
  project: ProjectDetail
  /** Broad managers and project-level managers can manage milestones. */
  canManage: boolean
}

const PAGE_SIZE = 20

const STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'achieved', label: 'Achieved' },
  { value: 'missed', label: 'Missed' },
]

const STATUS_TONE: Record<MilestoneStatus, 'neutral' | 'info' | 'success' | 'danger'> = {
  pending: 'neutral',
  achieved: 'success',
  missed: 'danger',
}

function formatDueDate(value: string | null): string {
  if (!value) return 'No due date'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/**
 * Project Milestones tab.
 *
 * Phase 8 (P8-FE-06): read-only list with status filter and pagination.
 * Create/edit/delete/status-update are added by P8-FE-07a–07c.
 */
export function MilestoneListTab({ project, canManage }: MilestoneListTabProps) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingMilestone, setEditingMilestone] = useState<MilestoneResponse | null>(null)

  const [pendingMilestoneId, setPendingMilestoneId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const updateMutation = useMutation({
    mutationFn: ({ milestoneId, payload }: { milestoneId: string; payload: { status: MilestoneStatus } }) =>
      updateMilestone(milestoneId, payload),
    onMutate: ({ milestoneId }) => {
      setPendingMilestoneId(milestoneId)
      setActionError(null)
    },
    onSuccess: () => {
      setPendingMilestoneId(null)
      void queryClient.invalidateQueries({ queryKey: ['milestones', project.id] })
    },
    onError: (err: unknown) => {
      setPendingMilestoneId(null)
      setActionError(
        err instanceof Error ? err.message : 'Unable to update the milestone.',
      )
    },
  })

  const [deletingMilestone, setDeletingMilestone] = useState<MilestoneResponse | null>(null)
  const [deletePhase, setDeletePhase] = useState<'confirm' | 'processing' | 'success' | 'error'>('confirm')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (deleteTimeoutRef.current !== null) {
        window.clearTimeout(deleteTimeoutRef.current)
      }
    }
  }, [])

  const handleDeleteClick = (milestone: MilestoneResponse) => {
    setDeletingMilestone(milestone)
    setDeletePhase('confirm')
    setDeleteError(null)
  }

  const handleDeleteCancel = () => {
    if (deletePhase === 'processing' || deletePhase === 'success') return
    setDeletingMilestone(null)
    setDeletePhase('confirm')
    setDeleteError(null)
  }

  const handleDeleteConfirm = async () => {
    if (!deletingMilestone || (deletePhase !== 'confirm' && deletePhase !== 'error')) return
    setDeletePhase('processing')
    setDeleteError(null)
    try {
      await deleteMilestone(deletingMilestone.id)
      setDeletePhase('success')
      if (deleteTimeoutRef.current !== null) {
        window.clearTimeout(deleteTimeoutRef.current)
      }
      deleteTimeoutRef.current = window.setTimeout(() => {
        deleteTimeoutRef.current = null
        const lastOnPage = milestones.length === 1 && page > 1
        if (lastOnPage) setPage(page - 1)
        setDeletingMilestone(null)
        setDeletePhase('confirm')
        setDeleteError(null)
        void queryClient.invalidateQueries({ queryKey: ['milestones', project.id] })
      }, 1200)
    } catch (err: unknown) {
      setDeletePhase('error')
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete the milestone.',
      )
    }
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['milestones', project.id, page, statusFilter],
    queryFn: () =>
      getMilestones(project.id, {
        status: statusFilter ? (statusFilter as MilestoneStatus) : undefined,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
  })

  if (isLoading) {
    return <LoadingState message="Loading milestones..." />
  }

  if (isError) {
    return (
      <ErrorState
        message={
          error instanceof Error
            ? error.message
            : 'Unable to load milestones.'
        }
        onRetry={() => void refetch()}
      />
    )
  }

  const milestones = data?.items ?? []
  const total = data?.total ?? 0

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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Select
          label="Status"
          options={STATUS_FILTER_OPTIONS}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value)
            setPage(1)
          }}
          className="sm:max-w-[200px]"
        />
        {canManage && (
          <Button onClick={() => setIsCreateOpen(true)}>New milestone</Button>
        )}
      </div>

      {milestones.length === 0 ? (
        <EmptyState
          title="No milestones yet"
          description={
            canManage
              ? 'Create a milestone to mark a significant checkpoint.'
              : 'No milestones have been added to this project.'
          }
        />
      ) : (
        <div
          role="region"
          aria-label="Project milestones"
          tabIndex={0}
          className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-hidden"
        >
          <table className="min-w-full divide-y divide-[var(--border)]">
            <caption className="sr-only">Project milestones</caption>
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
                  Description
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
                >
                  Due date
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-[8px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase"
                >
                  Status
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
              {milestones.map((milestone: MilestoneResponse) => (
                <tr
                  key={milestone.id}
                  className="hover:bg-[var(--surface-subtle)]"
                >
                  <th
                    scope="row"
                    className="px-4 py-3 text-left align-top text-xs font-bold text-[var(--ink)]"
                  >
                    {milestone.title}
                  </th>
                  <td className="px-4 py-3 align-top text-xs text-[var(--ink-soft)]">
                    {milestone.description ?? '—'}
                  </td>
                  <td className="px-4 py-3 align-top text-xs whitespace-nowrap text-[var(--ink-soft)]">
                    {formatDueDate(milestone.due_date)}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    {canManage ? (
                      <Select
                        id={`milestone-status-${milestone.id}`}
                        aria-label={`Status for ${milestone.title}`}
                        options={[
                          { value: 'pending', label: 'Pending' },
                          { value: 'achieved', label: 'Achieved' },
                          { value: 'missed', label: 'Missed' },
                        ]}
                        value={milestone.status}
                        disabled={pendingMilestoneId === milestone.id}
                        onChange={(event) => {
                          updateMutation.mutate({
                            milestoneId: milestone.id,
                            payload: {
                              status: event.target.value as MilestoneStatus,
                            },
                          })
                        }}
                        className="min-w-[120px]"
                      />
                    ) : (
                      <Badge tone={STATUS_TONE[milestone.status]}>
                        {milestone.status === 'pending'
                          ? 'Pending'
                          : milestone.status === 'achieved'
                            ? 'Achieved'
                            : 'Missed'}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-2">
                      {canManage && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setEditingMilestone(milestone)}
                          aria-label={`Edit ${milestone.title}`}
                        >
                          Edit
                        </Button>
                      )}
                      {canManage && (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleDeleteClick(milestone)}
                          aria-label={`Delete ${milestone.title}`}
                          disabled={pendingMilestoneId === milestone.id}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {milestones.length > 0 && (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
        />
      )}

      <MilestoneCreateFormModal
        isOpen={isCreateOpen}
        projectId={project.id}
        onClose={() => setIsCreateOpen(false)}
      />

      <MilestoneEditModal
        isOpen={editingMilestone !== null}
        milestone={editingMilestone}
        projectId={project.id}
        onClose={() => setEditingMilestone(null)}
      />

      <ConfirmDialog
        isOpen={deletingMilestone !== null}
        title={
          deletePhase === 'success'
            ? 'Milestone deleted'
            : deletePhase === 'error'
              ? 'Delete failed'
              : 'Delete milestone'
        }
        description={
          deletePhase === 'processing'
            ? null
            : deletePhase === 'success'
              ? null
              : deletePhase === 'error'
                ? 'Please try again or cancel.'
                : deletingMilestone
                  ? `Delete "${deletingMilestone.title}"? This cannot be undone.`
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
            <span className="text-xs text-[var(--ink-soft)]">Deleting milestone...</span>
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
              Milestone deleted successfully!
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
              {deleteError ?? 'Unable to delete the milestone.'}
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  )
}