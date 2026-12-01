import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { createMilestone } from '../../../api/milestones'
import type { CreateMilestonePayload, MilestoneStatus } from '../../../api/milestones'
import type { ApiError } from '../../../api/errors'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { Textarea } from '../../../components/ui/Textarea'

const FORM_ID = 'milestone-create-form'

const MILESTONE_STATUS_OPTIONS: Array<{ value: MilestoneStatus; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'achieved', label: 'Achieved' },
  { value: 'missed', label: 'Missed' },
]

const milestoneFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title is required')
    .max(255, 'Title cannot exceed 255 characters'),
  description: z
    .string()
    .trim()
    .max(5000, 'Description cannot exceed 5000 characters'),
  due_date: z.string(),
  status: z.enum(['pending', 'achieved', 'missed']),
})

type MilestoneFormValues = z.infer<typeof milestoneFormSchema>

export interface MilestoneCreateFormModalProps {
  isOpen: boolean
  projectId: string
  onClose: () => void
  /** Called after a successful create so the parent can invalidate the list. */
  onCreated?: () => void
}

/**
 * Milestone create modal (P8-FE-07a).
 *
 * Creates a milestone with title, description, due date and status.
 * Validation mirrors the backend contract (title 1–255, description max 5000).
 */
export function MilestoneCreateFormModal({
  isOpen,
  projectId,
  onClose,
  onCreated,
}: MilestoneCreateFormModalProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    setError,
  } = useForm<MilestoneFormValues>({
    defaultValues: {
      title: '',
      description: '',
      due_date: '',
      status: 'pending',
    },
  })

  const createMutation = useMutation({
    mutationFn: (payload: CreateMilestonePayload) =>
      createMilestone(projectId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['milestones', projectId] })
    },
  })

  const isFormPending = isSubmitting || createMutation.isPending

  useEffect(() => {
    if (!isOpen) return
    reset({
      title: '',
      description: '',
      due_date: '',
      status: 'pending',
    })
  }, [isOpen, reset])

  const handleClose = () => {
    if (isFormPending) return
    setServerError(null)
    onClose()
  }

  const handleFormSubmit = async (values: MilestoneFormValues) => {
    setServerError(null)

    const parsed = milestoneFormSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (
          field === 'title' ||
          field === 'description' ||
          field === 'due_date' ||
          field === 'status'
        ) {
          setError(field as keyof MilestoneFormValues, {
            type: 'validation',
            message: issue.message,
          })
        }
      })
      return
    }

    const payload: CreateMilestonePayload = {
      title: parsed.data.title,
      description: parsed.data.description || null,
      due_date: parsed.data.due_date || null,
      status: parsed.data.status,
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
            field === 'due_date' ||
            field === 'status'
          ) {
            setError(field as keyof MilestoneFormValues, {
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
            : 'Unable to create the milestone. Please try again.',
      )
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      disableClose={isFormPending}
      title="New milestone"
      description="Create a milestone to mark a significant checkpoint."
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
            Create milestone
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
          placeholder="Milestone title"
        />

        <Textarea
          label="Description"
          {...register('description')}
          error={errors.description?.message}
          placeholder="Optional description"
          rows={3}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Due date"
            type="date"
            {...register('due_date')}
            error={errors.due_date?.message}
          />
          <Select
            label="Status"
            options={MILESTONE_STATUS_OPTIONS}
            {...register('status')}
            error={errors.status?.message}
          />
        </div>
      </form>
    </Modal>
  )
}