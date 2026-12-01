import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { createTask } from '../../../api/tasks'
import type { CreateTaskPayload, TaskPriority, TaskStatus } from '../../../api/tasks'
import { getUsers } from '../../../api/users'
import type { ApiError } from '../../../api/errors'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { Textarea } from '../../../components/ui/Textarea'

const FORM_ID = 'task-create-form'
const USERS_LIMIT = 100

const TASK_STATUS_OPTIONS: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
]

const TASK_PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

const taskFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title is required')
    .max(255, 'Title cannot exceed 255 characters'),
  description: z
    .string()
    .trim()
    .max(5000, 'Description cannot exceed 5000 characters'),
  status: z.enum(['todo', 'in_progress', 'done']),
  priority: z.enum(['low', 'medium', 'high']),
  assignee_id: z.string(),
})

type TaskFormValues = z.infer<typeof taskFormSchema>

export interface TaskCreateFormModalProps {
  isOpen: boolean
  projectId: string
  onClose: () => void
  /** Called after a successful create so the parent can invalidate the task list. */
  onCreated?: () => void
}

/**
 * Task create modal.
 *
 * Phase 8 (P8-FE-05a): creates a task with title, description, status, priority
 * and optional assignee. Validation mirrors the backend contract (title 1–255,
 * description max 5000). Assignee options come from `GET /users?limit=100`.
 */
export function TaskCreateFormModal({
  isOpen,
  projectId,
  onClose,
  onCreated,
}: TaskCreateFormModalProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    setError,
  } = useForm<TaskFormValues>({
    defaultValues: {
      title: '',
      description: '',
      status: 'todo',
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

  const createMutation = useMutation({
    mutationFn: (payload: CreateTaskPayload) => createTask(projectId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', projectId] })
    },
  })

  const isFormPending = isSubmitting || createMutation.isPending

  useEffect(() => {
    if (!isOpen) return
    reset({
      title: '',
      description: '',
      status: 'todo',
      priority: 'medium',
      assignee_id: '',
    })
  }, [isOpen, reset])

  const handleClose = () => {
    if (isFormPending) return
    setServerError(null)
    onClose()
  }

  const handleFormSubmit = async (values: TaskFormValues) => {
    setServerError(null)

    const parsed = taskFormSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (
          field === 'title' ||
          field === 'description' ||
          field === 'status' ||
          field === 'priority' ||
          field === 'assignee_id'
        ) {
          setError(field as keyof TaskFormValues, {
            type: 'validation',
            message: issue.message,
          })
        }
      })
      return
    }

    const payload: CreateTaskPayload = {
      title: parsed.data.title,
      description: parsed.data.description || null,
      status: parsed.data.status,
      priority: parsed.data.priority,
      assignee_id: parsed.data.assignee_id || null,
    }

    try {
      await createMutation.mutateAsync(payload)
      reset()
      onClose()
      onCreated?.()
    } catch (err: unknown) {
      const apiError = err as ApiError | null
      if (apiError?.fieldErrors) {
        Object.entries(apiError.fieldErrors).forEach(([field, message]) => {
          if (
            field === 'title' ||
            field === 'description' ||
            field === 'status' ||
            field === 'priority' ||
            field === 'assignee_id'
          ) {
            setError(field as keyof TaskFormValues, {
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
            : 'Unable to create the task. Please try again.',
      )
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      disableClose={isFormPending}
      title="New task"
      description="Create a task and optionally assign it to a team member."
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
            Create task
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Status"
            options={TASK_STATUS_OPTIONS}
            {...register('status')}
            error={errors.status?.message}
          />
          <Select
            label="Priority"
            options={TASK_PRIORITY_OPTIONS}
            {...register('priority')}
            error={errors.priority?.message}
          />
        </div>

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