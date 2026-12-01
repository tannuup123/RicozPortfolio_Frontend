import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { updateMilestone } from '../../../api/milestones'
import type { MilestoneResponse, MilestoneStatus, UpdateMilestonePayload } from '../../../api/milestones'
import type { ApiError } from '../../../api/errors'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { Textarea } from '../../../components/ui/Textarea'

const FORM_ID = 'milestone-edit-form'

const MILESTONE_STATUS_OPTIONS: Array<{ value: MilestoneStatus; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'achieved', label: 'Achieved' },
  { value: 'missed', label: 'Missed' },
]

const milestoneEditSchema = z.object({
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

type MilestoneEditFormValues = z.infer<typeof milestoneEditSchema>

export interface MilestoneEditModalProps {
  isOpen: boolean
  /** The milestone being edited. `null` keeps the modal closed. */
  milestone: MilestoneResponse | null
  projectId: string
  onClose: () => void
  /** Called after a successful update. */
  onUpdated?: () => void
}

/**
 * Milestone edit modal (P8-FE-07b).
 *
 * Edits title, description, due date and status. Only changed fields are
 * sent (PATCH semantics). Manager-level gating is enforced by the parent;
 * backend remains authoritative.
 */
export function MilestoneEditModal({
  isOpen,
  milestone,
  projectId,
  onClose,
  onUpdated,
}: MilestoneEditModalProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    setError,
  } = useForm<MilestoneEditFormValues>({
    defaultValues: {
      title: '',
      description: '',
      due_date: '',
      status: 'pending',
    },
  })

  const updateMutation = useMutation({
    mutationFn: (payload: UpdateMilestonePayload) =>
      updateMilestone(milestone!.id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['milestones', projectId] })
    },
  })

  const isFormPending = isSubmitting || updateMutation.isPending

  useEffect(() => {
    if (!isOpen || !milestone) return
    reset({
      title: milestone.title,
      description: milestone.description ?? '',
      due_date: milestone.due_date ?? '',
      status: milestone.status,
    })
  }, [isOpen, milestone, reset])

  // Clear stale server errors when the edited milestone changes (render-phase,
  // avoiding setState inside useEffect). Reopen is handled by handleClose.
  const prevMilestoneIdRef = useRef(milestone?.id)
  if (prevMilestoneIdRef.current !== milestone?.id) {
    prevMilestoneIdRef.current = milestone?.id
    setServerError(null)
  }

  const handleClose = () => {
    if (isFormPending) return
    setServerError(null)
    onClose()
  }

  const handleFormSubmit = async (values: MilestoneEditFormValues) => {
    if (!milestone) return
    setServerError(null)

    const parsed = milestoneEditSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (
          field === 'title' ||
          field === 'description' ||
          field === 'due_date' ||
          field === 'status'
        ) {
          setError(field as keyof MilestoneEditFormValues, {
            type: 'validation',
            message: issue.message,
          })
        }
      })
      return
    }

    const payload: UpdateMilestonePayload = {}

    if (parsed.data.title !== milestone.title) {
      payload.title = parsed.data.title
    }

    const newDescription = parsed.data.description.trim() || null
    if (newDescription !== milestone.description) {
      payload.description = newDescription
    }

    const newDueDate = parsed.data.due_date || null
    if (newDueDate !== milestone.due_date) {
      payload.due_date = newDueDate
    }

    if (parsed.data.status !== milestone.status) {
      payload.status = parsed.data.status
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
            field === 'due_date' ||
            field === 'status'
          ) {
            setError(field as keyof MilestoneEditFormValues, {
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
            : 'Unable to update the milestone. Please try again.',
      )
    }
  }

  if (!isOpen || !milestone) return null

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      disableClose={isFormPending}
      title="Edit milestone"
      description="Update the milestone details, due date and status."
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