import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { updateTask } from '../../../api/tasks'
import type { TaskPriority, TaskResponse, UpdateTaskPayload } from '../../../api/tasks'
import { getUsers } from '../../../api/users'
import type { ApiError } from '../../../api/errors'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { Textarea } from '../../../components/ui/Textarea'

const FORM_ID = 'task-edit-form'
const USERS_LIMIT = 100

const TASK_PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

const taskEditSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title is required')
    .max(255, 'Title cannot exceed 255 characters'),
  description: z
    .string()
    .trim()
    .max(5000, 'Description cannot exceed 5000 characters'),
  priority: z.enum(['low', 'medium', 'high']),
  assignee_id: z.string(),
})

type TaskEditFormValues = z.infer<typeof taskEditSchema>

export interface TaskEditModalProps {
  isOpen: boolean
  /** The task being edited. `null` keeps the modal closed. */
  task: TaskResponse | null
  projectId: string
  onClose: () => void
  /** Called after a successful update. */
  onUpdated?: () => void
}

/**
 * Task edit modal (P8-FE-05b).
 *
 * Edits title, description, priority and assignee. Only changed fields are
 * sent (PATCH semantics). Manager-level (`canManage`) gating is enforced by
 * the parent; backend remains authoritative.
 */
export function TaskEditModal({
  isOpen,
  task,
  projectId,
  onClose,
  onUpdated,
}: TaskEditModalProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  // Clear stale server errors when the edited task changes (render-phase,
  // avoiding setState inside useEffect). Reopen is handled by handleClose.
  const prevTaskIdRef = useRef(task?.id)
  if (prevTaskIdRef.current !== task?.id) {
    prevTaskIdRef.current = task?.id
    setServerError(null)
  }

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    setError,
  } = useForm<TaskEditFormValues>({
    defaultValues: {
      title: '',
      description: '',
      priority: 'medium',
      assignee_id: '',
    },
  })

  const usersQuery = useQuery({
    queryKey: ['users', { limit: USERS_LIMIT }],
    queryFn: () => getUsers({ limit: USERS_LIMIT }),
    enabled: isOpen,
  })

  const users = usersQuery.data?.items ?? []

  const assigneeOptions = [
    { value: '', label: 'Unassigned' },
    ...users.map((user) => ({
      value: user.id,
      label: `${user.name} (${user.email})`,
    })),
  ]

  const updateMutation = useMutation({
    mutationFn: (payload: UpdateTaskPayload) =>
      updateTask(task!.id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', projectId] })
    },
  })

  const isFormPending = isSubmitting || updateMutation.isPending

  useEffect(() => {
    if (!isOpen || !task) return
    reset({
      title: task.title,
      description: task.description ?? '',
      priority: task.priority,
      assignee_id: task.assignee_id ?? '',
    })
  }, [isOpen, task, reset])

  const handleClose = () => {
    if (isFormPending) return
    setServerError(null)
    onClose()
  }

  const handleFormSubmit = async (values: TaskEditFormValues) => {
    if (!task) return
    setServerError(null)

    const parsed = taskEditSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (
          field === 'title' ||
          field === 'description' ||
          field === 'priority' ||
          field === 'assignee_id'
        ) {
          setError(field as keyof TaskEditFormValues, {
            type: 'validation',
            message: issue.message,
          })
        }
      })
      return
    }

    const payload: UpdateTaskPayload = {}

    if (parsed.data.title !== task.title) {
      payload.title = parsed.data.title
    }

    const newDescription = parsed.data.description.trim() || null
    if (newDescription !== task.description) {
      payload.description = newDescription
    }

    if (parsed.data.priority !== task.priority) {
      payload.priority = parsed.data.priority
    }

    const newAssignee = parsed.data.assignee_id || null
    if (newAssignee !== task.assignee_id) {
      payload.assignee_id = newAssignee
    }

    // Nothing changed — just close.
    if (Object.keys(payload).length === 0) {
      onClose()
      return
    }

    try {
      await updateMutation.mutateAsync(payload)
      reset()
      onClose()
      onUpdated?.()
    } catch (err: unknown) {
      const apiError = err as ApiError | null
      if (apiError?.fieldErrors) {
        Object.entries(apiError.fieldErrors).forEach(([field, message]) => {
          if (
            field === 'title' ||
            field === 'description' ||
            field === 'priority' ||
            field === 'assignee_id'
          ) {
            setError(field as keyof TaskEditFormValues, {
              type: 'server',
              message,
            })
          }
        })
      }
      setServerError(
        err instanceof Error && !apiError?.fieldErrors
          ? err.message
          : apiError?.fieldErrors
            ? null
            : 'Unable to update the task. Please try again.',
      )
    }
  }

  if (!isOpen || !task) return null

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      disableClose={isFormPending}
      title="Edit task"
      description="Update the task details, priority and assignee."
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button
            variant="secondary"
            onClick={handleClose}
            disabled={isFormPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            isLoading={isFormPending}
            disabled={isFormPending}
          >
            Save changes
          </Button>
        </div>
      }
    >
      <form
        id={FORM_ID}
        onSubmit={handleSubmit(handleFormSubmit)}
        className="space-y-4"
        noValidate
      >
        {usersQuery.isError && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[color-mix(in_srgb,var(--danger)_45%,transparent)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            <p>
              {usersQuery.error instanceof Error
                ? usersQuery.error.message
                : 'Unable to load users.'}
            </p>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[color-mix(in_srgb,var(--danger)_45%,transparent)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {serverError}
          </div>
        )}

        <Input
          label="Title"
          {...register('title')}
          error={errors.title?.message}
          placeholder="Task title"
        />

        <Textarea
          label="Description"
          {...register('description')}
          error={errors.description?.message}
          placeholder="Optional description"
          rows={3}
        />

        <Select
          label="Priority"
          options={TASK_PRIORITY_OPTIONS}
          {...register('priority')}
          error={errors.priority?.message}
        />

        <Select
          label="Assignee"
          options={assigneeOptions}
          {...register('assignee_id')}
          error={errors.assignee_id?.message}
          hint={usersQuery.isLoading ? 'Loading users...' : undefined}
        />
      </form>
    </Modal>
  )
}