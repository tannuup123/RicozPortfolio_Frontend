import { expect, test } from '@playwright/test'
import {
  BACKEND_URL,
  DEFAULT_PASSWORD,
  addProjectMemberApi,
  createPortfolioApi,
  createProjectApi,
  createUser,
  gotoProject,
  loginViaUI,
  registerAccount,
  uniqueEmail,
  uniqueName,
} from './phase7-helpers'

const API = `${BACKEND_URL}/api/v1`

async function registerAdminAndProject(request: any, suffix: string) {
  const admin = await registerAccount(request, suffix)
  const portfolio = await createPortfolioApi(request, admin.token, uniqueName('P8 Portfolio'))
  const project = await createProjectApi(request, admin.token, {
    name: uniqueName('P8 Project'),
    portfolio_id: portfolio.id,
  })
  return { admin, portfolio, project }
}

async function createTaskApi(
  request: any,
  token: string,
  projectId: string,
  title: string,
  assigneeId: string | null = null,
  overrides: {
    status?: 'todo' | 'in_progress' | 'done'
    priority?: 'low' | 'medium' | 'high'
  } = {},
): Promise<{ id: string }> {
  const response = await request.post(`${API}/projects/${projectId}/tasks`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      title,
      description: `Phase 8 E2E task: ${title}`,
      status: overrides.status ?? 'todo',
      priority: overrides.priority ?? 'medium',
      assignee_id: assigneeId,
    },
  })
  expect(response.status(), `Create task failed: ${title}`).toBe(201)
  return (await response.json()) as { id: string }
}

async function createMilestoneApi(
  request: any,
  token: string,
  projectId: string,
  title: string,
  dueDate: string | null = null,
): Promise<{ id: string }> {
  const response = await request.post(`${API}/projects/${projectId}/milestones`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      title,
      description: `Phase 8 E2E milestone: ${title}`,
      due_date: dueDate,
      status: 'pending',
    },
  })
  expect(response.status(), `Create milestone failed: ${title}`).toBe(201)
  return (await response.json()) as { id: string }
}

test.describe('Phase 8: project detail tabs', () => {
  test('tasks and milestones tabs render and switch with keyboard navigation', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-tabs')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)

    const tasksTab = page.getByRole('tab', { name: 'Tasks' })
    const milestonesTab = page.getByRole('tab', { name: 'Milestones' })
    await expect(tasksTab).toBeVisible()
    await expect(milestonesTab).toBeVisible()

    await tasksTab.click()
    await expect(page.getByText('No tasks yet')).toBeVisible({ timeout: 20000 })

    await milestonesTab.click()
    await expect(page.getByText('No milestones yet')).toBeVisible({ timeout: 20000 })

    // Keyboard navigation: focus Tasks, ArrowRight -> Milestones
    await tasksTab.click()
    await tasksTab.focus()
    await page.keyboard.press('ArrowRight')
    await expect(milestonesTab).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('Home')
    await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await page.keyboard.press('End')
    await expect(milestonesTab).toHaveAttribute('aria-selected', 'true')
  })
})

test.describe('Phase 8: tasks', () => {
  test('manager can create a task and it appears in the list', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-create')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    const taskTitle = uniqueName('E2E Task')
    await page.getByRole('button', { name: 'New task' }).click()
    await expect(page.getByRole('heading', { name: 'New task' })).toBeVisible()

    await page.getByLabel('Title').fill(taskTitle)
    await page.getByRole('button', { name: 'Create task' }).click()

    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })
  })

  test('task create button is disabled while pending and submits only once', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-dup-submit')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    const taskTitle = uniqueName('Single Submit Task')
    let createRequests = 0
    let releaseCreate: () => void = () => {}
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve
    })

    await page.route(
      (url) => url.pathname.endsWith(`/projects/${project.id}/tasks`),
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        createRequests += 1
        await createGate
        await route.continue()
      },
    )

    await page.getByRole('button', { name: 'New task' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Title').fill(taskTitle)

    const createButton = dialog.getByRole('button', { name: 'Create task' })
    await createButton.click()

    // The pending state must disable the submit button before the request completes.
    await expect(createButton).toBeDisabled({ timeout: 5000 })
    expect(createRequests).toBe(1)

    releaseCreate()
    await expect(dialog).toBeHidden({ timeout: 20000 })
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    // Exactly one POST was sent and exactly one task exists.
    expect(createRequests).toBe(1)
    const listResponse = await request.get(
      `${API}/projects/${project.id}/tasks?limit=100`,
      { headers: { Authorization: `Bearer ${admin.token}` } },
    )
    expect(listResponse.status()).toBe(200)
    const list = (await listResponse.json()) as {
      items: Array<{ id: string; title: string }>
      total: number
    }
    expect(list.total).toBe(1)
    expect(list.items.filter((task) => task.title === taskTitle)).toHaveLength(1)
  })

  test('create task validates empty title', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-validate')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    await page.getByRole('button', { name: 'New task' }).click()
    await page.getByRole('button', { name: 'Create task' }).click()

    await expect(page.getByText('Title is required')).toBeVisible({ timeout: 10000 })
  })

  test('manager can edit a task title and priority', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-edit')
    const taskTitle = uniqueName('Edit Task')
    await createTaskApi(request, admin.token, project.id, taskTitle)
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Edit ${taskTitle}` }).click()
    await expect(page.getByRole('heading', { name: 'Edit task' })).toBeVisible()

    const newTitle = `${taskTitle} (edited)`
    const newPriority = 'high'
    await page.getByLabel('Title').fill(newTitle)
    await page.getByLabel('Priority', { exact: true }).selectOption(newPriority)

    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(page.getByText(newTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    // Verify priority persisted: reopen edit modal and check selected value.
    await page.getByRole('button', { name: `Edit ${newTitle}` }).click()
    await expect(page.getByRole('heading', { name: 'Edit task' })).toBeVisible()
    await expect(page.getByLabel('Priority', { exact: true })).toHaveValue(newPriority)
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Verify persistence after reload, including the row-level priority.
    await page.reload()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText(newTitle, { exact: true })).toBeVisible({ timeout: 20000 })
    await expect(page.getByLabel(`Priority for ${newTitle}`)).toHaveValue(newPriority, {
      timeout: 20000,
    })

    // Reopen the modal after reload to confirm the persisted priority.
    await page.getByRole('button', { name: `Edit ${newTitle}` }).click()
    await expect(page.getByRole('heading', { name: 'Edit task' })).toBeVisible()
    await expect(page.getByLabel('Priority', { exact: true })).toHaveValue(newPriority)
    await page.getByRole('button', { name: 'Cancel' }).click()
  })

  test('manager can delete a task after confirmation', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-delete')
    const taskTitle = uniqueName('Delete Task')
    await createTaskApi(request, admin.token, project.id, taskTitle)
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Delete ${taskTitle}` }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Delete' })).toBeVisible()

    // Cancel first
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible()

    // Confirm delete
    await page.getByRole('button', { name: `Delete ${taskTitle}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Task deleted successfully!')).toBeVisible({ timeout: 10000 })
    await expect(page.getByText(taskTitle, { exact: true })).toBeHidden({ timeout: 20000 })
  })

  test('team member can update status on own assigned task only', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-tm')
    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8tm'),
      name: 'Phase8 Team Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    // A second team member owns the other task, so the disabled status control
    // proves assignment-based RBAC rather than merely "unassigned".
    const otherMember = await createUser(request, admin.token, {
      email: uniqueEmail('p8tm-other'),
      name: 'Phase8 Other Team Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, otherMember.id, 'member')

    const ownTitle = uniqueName('Own Task')
    const otherTitle = uniqueName('Other Task')
    const ownTask = await createTaskApi(request, admin.token, project.id, ownTitle, member.id)
    const otherTask = await createTaskApi(
      request,
      admin.token,
      project.id,
      otherTitle,
      otherMember.id,
    )

    await loginViaUI(page, member.email, DEFAULT_PASSWORD)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    await expect(page.getByText(ownTitle, { exact: true })).toBeVisible({ timeout: 20000 })
    await expect(page.getByText(otherTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    // Own task status select is enabled; the other member's task is disabled.
    const ownStatus = page.getByLabel(`Status for ${ownTitle}`)
    await expect(ownStatus).toBeEnabled()
    const otherStatus = page.getByLabel(`Status for ${otherTitle}`)
    await expect(otherStatus).toBeDisabled()

    // Priority and assignee are manager-only controls, even on the own task.
    await expect(page.getByLabel(`Priority for ${ownTitle}`)).toBeDisabled()
    await expect(page.getByLabel(`Priority for ${otherTitle}`)).toBeDisabled()
    await expect(page.getByLabel(`Assignee for ${ownTitle}`)).toHaveValue(member.id)
    await expect(page.getByLabel(`Assignee for ${ownTitle}`)).toBeDisabled()
    await expect(page.getByLabel(`Assignee for ${otherTitle}`)).toHaveValue(otherMember.id)
    await expect(page.getByLabel(`Assignee for ${otherTitle}`)).toBeDisabled()

    // No edit/delete buttons for team members, on either task.
    for (const title of [ownTitle, otherTitle]) {
      await expect(page.getByRole('button', { name: `Edit ${title}` })).toHaveCount(0)
      await expect(page.getByRole('button', { name: `Delete ${title}` })).toHaveCount(0)
    }

    // Actually change own task status via UI.
    await ownStatus.selectOption('in_progress')
    await expect(ownStatus).toHaveValue('in_progress', { timeout: 10000 })

    // Verify persistence after reload.
    await page.reload()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    const reloadedOwnStatus = page.getByLabel(`Status for ${ownTitle}`)
    await expect(reloadedOwnStatus).toHaveValue('in_progress', { timeout: 20000 })
    await expect(reloadedOwnStatus).toBeEnabled()

    // The other member's task is unchanged and remains non-editable.
    const reloadedOtherStatus = page.getByLabel(`Status for ${otherTitle}`)
    await expect(reloadedOtherStatus).toHaveValue('todo')
    await expect(reloadedOtherStatus).toBeDisabled()
    await expect(page.getByLabel(`Assignee for ${otherTitle}`)).toHaveValue(otherMember.id)

    // Confirm the persisted state through the API, not only the UI cache.
    const listResponse = await request.get(
      `${API}/projects/${project.id}/tasks?limit=100`,
      { headers: { Authorization: `Bearer ${admin.token}` } },
    )
    expect(listResponse.status()).toBe(200)
    const list = (await listResponse.json()) as {
      items: Array<{ id: string; status: string; assignee_id: string | null }>
    }
    const ownFromApi = list.items.find((task) => task.id === ownTask.id)
    const otherFromApi = list.items.find((task) => task.id === otherTask.id)
    expect(ownFromApi?.status).toBe('in_progress')
    expect(otherFromApi?.status).toBe('todo')
    expect(otherFromApi?.assignee_id).toBe(otherMember.id)
  })

  test('team member cannot see New task button', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-nobutton')
    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8nb'),
      name: 'Phase8 NB Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    await loginViaUI(page, member.email, DEFAULT_PASSWORD)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0)
  })
})

test.describe('Phase 8: task filter API contract (UI filter controls absent)', () => {
  // The Phase 8 task tab currently exposes no status/priority/assignee filter
  // controls, so UI filter coverage is not possible without an app change.
  // This test covers the verified backend filter contract used by src/api/tasks.ts.
  test('task list API filters by status, priority and assignee', async ({ request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-filters-api')
    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8filter'),
      name: 'Phase8 Filter Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    const todoHigh = await createTaskApi(
      request,
      admin.token,
      project.id,
      'Filter Todo High',
      member.id,
      { status: 'todo', priority: 'high' },
    )
    await createTaskApi(
      request,
      admin.token,
      project.id,
      'Filter Progress Medium',
      null,
      { status: 'in_progress', priority: 'medium' },
    )
    const doneLow = await createTaskApi(
      request,
      admin.token,
      project.id,
      'Filter Done Low',
      member.id,
      { status: 'done', priority: 'low' },
    )

    const getFiltered = async (query: string) => {
      const response = await request.get(
        `${API}/projects/${project.id}/tasks?${query}`,
        { headers: { Authorization: `Bearer ${admin.token}` } },
      )
      expect(response.status()).toBe(200)
      return (await response.json()) as {
        items: Array<{ id: string }>
        total: number
      }
    }

    const byStatus = await getFiltered('status=todo')
    expect(byStatus.total).toBe(1)
    expect(byStatus.items.map((item) => item.id)).toEqual([todoHigh.id])

    const byPriority = await getFiltered('priority=high')
    expect(byPriority.total).toBe(1)
    expect(byPriority.items.map((item) => item.id)).toEqual([todoHigh.id])

    const byAssignee = await getFiltered(`assignee_id=${member.id}`)
    expect(byAssignee.total).toBe(2)
    expect(byAssignee.items.map((item) => item.id).sort()).toEqual(
      [todoHigh.id, doneLow.id].sort(),
    )

    const combined = await getFiltered(`status=todo&assignee_id=${member.id}`)
    expect(combined.total).toBe(1)
    expect(combined.items[0]?.id).toBe(todoHigh.id)

    const noMatch = await getFiltered('status=done&priority=high')
    expect(noMatch.total).toBe(0)
    expect(noMatch.items).toHaveLength(0)

    const unfiltered = await getFiltered('limit=100')
    expect(unfiltered.total).toBe(3)
  })
})

test.describe('Phase 8: milestones', () => {
  test('manager can create a milestone and it appears in the list', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-create')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    const msTitle = uniqueName('E2E Milestone')
    await page.getByRole('button', { name: 'New milestone' }).click()
    await expect(page.getByRole('heading', { name: 'New milestone' })).toBeVisible()

    await page.getByLabel('Title').fill(msTitle)
    await page.getByLabel('Due date').fill('2026-12-31')
    await page.getByRole('button', { name: 'Create milestone' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })
  })

  test('milestone create validates title boundaries and creates nothing on invalid submit', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-validation')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await page.getByRole('button', { name: 'New milestone' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'New milestone' })).toBeVisible()
    const createButton = dialog.getByRole('button', { name: 'Create milestone' })
    const titleInput = dialog.getByLabel('Title')

    // Empty title.
    await createButton.click()
    await expect(dialog.getByText('Title is required')).toBeVisible({ timeout: 10000 })

    // Whitespace-only title is trimmed to empty.
    await titleInput.fill('   ')
    await createButton.click()
    await expect(dialog.getByText('Title is required')).toBeVisible({ timeout: 10000 })

    // 256 characters exceeds the 255-character limit.
    await titleInput.fill('M'.repeat(256))
    await createButton.click()
    await expect(
      dialog.getByText('Title cannot exceed 255 characters'),
    ).toBeVisible({ timeout: 10000 })

    // Invalid submissions never reach the API.
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('No milestones yet')).toBeVisible({ timeout: 20000 })

    const listResponse = await request.get(
      `${API}/projects/${project.id}/milestones?limit=100`,
      { headers: { Authorization: `Bearer ${admin.token}` } },
    )
    expect(listResponse.status()).toBe(200)
    const list = (await listResponse.json()) as {
      items: Array<{ id: string }>
      total: number
    }
    expect(list.total).toBe(0)
    expect(list.items).toHaveLength(0)
  })

  test('manager can edit a milestone title and due date', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-edit')
    const msTitle = uniqueName('Edit MS')
    await createMilestoneApi(request, admin.token, project.id, msTitle, '2026-11-30')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Edit ${msTitle}` }).click()
    await expect(page.getByRole('heading', { name: 'Edit milestone' })).toBeVisible()

    const newTitle = `${msTitle} (edited)`
    await page.getByLabel('Title').fill(newTitle)
    await page.getByLabel('Due date').fill('2027-01-15')
    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(page.getByText(newTitle, { exact: true })).toBeVisible({ timeout: 20000 })
  })

  test('manager can clear milestone description and due date', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-clear')
    const msTitle = uniqueName('Clear MS')
    await createMilestoneApi(request, admin.token, project.id, msTitle, '2026-11-30')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Edit ${msTitle}` }).click()
    await page.getByLabel('Description').fill('')
    await page.getByLabel('Due date').fill('')
    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })
    await expect(page.getByText('No due date')).toBeVisible({ timeout: 20000 })
  })

  test('manager can update milestone status', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-status')
    const msTitle = uniqueName('Status MS')
    await createMilestoneApi(request, admin.token, project.id, msTitle, null)
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    const statusSelect = page.getByLabel(`Status for ${msTitle}`)
    await statusSelect.selectOption('achieved')
    await expect(statusSelect).toHaveValue('achieved', { timeout: 10000 })
  })

  test('manager can delete a milestone after confirmation', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-delete')
    const msTitle = uniqueName('Delete MS')
    await createMilestoneApi(request, admin.token, project.id, msTitle, null)
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Delete ${msTitle}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Milestone deleted successfully!')).toBeVisible({ timeout: 10000 })
    await expect(page.getByText(msTitle, { exact: true })).toBeHidden({ timeout: 20000 })
  })

  test('milestone delete can be cancelled', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-cancel')
    const msTitle = uniqueName('Cancel MS')
    await createMilestoneApi(request, admin.token, project.id, msTitle, null)
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: `Delete ${msTitle}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText(msTitle, { exact: true })).toBeVisible()
  })

  test('milestone status filter works', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-filter')
    const pendingTitle = uniqueName('Pending MS')
    const achievedTitle = uniqueName('Achieved MS')
    await createMilestoneApi(request, admin.token, project.id, pendingTitle, null)
    const m2 = await createMilestoneApi(request, admin.token, project.id, achievedTitle, null)
    // mark achieved via API
    await request.patch(`${API}/milestones/${m2.id}`, {
      headers: { Authorization: `Bearer ${admin.token}` },
      data: { status: 'achieved' },
    })

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await page.getByLabel('Status', { exact: true }).selectOption('achieved')
    await expect(page.getByText(achievedTitle, { exact: true })).toBeVisible({ timeout: 20000 })
    await expect(page.getByText(pendingTitle, { exact: true })).toBeHidden({ timeout: 10000 })
  })

  test('team member sees milestones read-only', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-ro')
    const msTitle = uniqueName('RO Milestone')
    await createMilestoneApi(request, admin.token, project.id, msTitle, null)

    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8msro'),
      name: 'Phase8 MS RO Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    await loginViaUI(page, member.email, DEFAULT_PASSWORD)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()

    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    // Row-scoped assertions: the milestone itself exposes no mutation controls.
    const region = page.getByRole('region', { name: 'Project milestones' })
    const row = region.locator('tbody tr').filter({ hasText: msTitle })
    await expect(row).toHaveCount(1)
    await expect(row.getByRole('button')).toHaveCount(0)
    await expect(row.getByRole('combobox')).toHaveCount(0)
    await expect(row.getByText('Pending', { exact: true })).toBeVisible()

    // No create control, but the read-only status filter remains available.
    await expect(page.getByRole('button', { name: 'New milestone' })).toHaveCount(0)
    await expect(page.getByLabel('Status', { exact: true })).toBeVisible()
    await expect(page.getByLabel(`Status for ${msTitle}`)).toHaveCount(0)
  })
})

test.describe('Phase 8: task states', () => {
  test('task list shows loading state for a delayed response', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-loading')
    await loginViaUI(page, admin.email, admin.password)
    await page.route((url) => /\/projects\/[^/]+\/tasks/.test(url.pathname), async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      await new Promise((resolve) => setTimeout(resolve, 2000))
      await route.continue()
    })
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText('Loading tasks...')).toBeVisible({ timeout: 5000 })
  })

  test('task list shows error state for a 500 and recovers on Retry', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-error')
    await loginViaUI(page, admin.email, admin.password)

    let taskCalls = 0
    await page.route((url) => /\/projects\/[^/]+\/tasks/.test(url.pathname), async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      taskCalls += 1
      if (taskCalls <= 5) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Server error' }),
        })
        return
      }
      await route.continue()
    })

    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    const errorState = page.getByRole('alert').filter({ hasText: 'Server error' })
    await expect(errorState).toBeVisible({ timeout: 20000 })
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(errorState).toBeHidden({ timeout: 20000 })
  })

  test('task list shows empty state', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-empty2')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText('No tasks yet')).toBeVisible({ timeout: 20000 })
  })
})

test.describe('Phase 8: milestone states', () => {
  test('milestone list shows loading state for a delayed response', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-loading')
    await loginViaUI(page, admin.email, admin.password)
    await page.route((url) => /\/projects\/[^/]+\/milestones/.test(url.pathname), async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      await new Promise((resolve) => setTimeout(resolve, 2000))
      await route.continue()
    })
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()
    await expect(page.getByText('Loading milestones...')).toBeVisible({ timeout: 5000 })
  })

  test('milestone list shows error state for a 500 and recovers on Retry', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-error')
    await loginViaUI(page, admin.email, admin.password)

    let msCalls = 0
    await page.route((url) => /\/projects\/[^/]+\/milestones/.test(url.pathname), async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      msCalls += 1
      if (msCalls <= 5) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Server error' }),
        })
        return
      }
      await route.continue()
    })

    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()
    const errorState = page.getByRole('alert').filter({ hasText: 'Server error' })
    await expect(errorState).toBeVisible({ timeout: 20000 })
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(errorState).toBeHidden({ timeout: 20000 })
  })

  test('milestone list shows empty state', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-empty2')
    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()
    await expect(page.getByText('No milestones yet')).toBeVisible({ timeout: 20000 })
  })
})

test.describe('Phase 8: mutation error handling', () => {
  test('task edit surfaces a real backend 422 field error and keeps data unchanged', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-edit-422')
    const taskTitle = uniqueName('422 Edit Task')
    const task = await createTaskApi(request, admin.token, project.id, taskTitle)

    // Capture the real backend validation response, then replay it through the
    // UI route so the test asserts the actual contract shape.
    const invalidResponse = await request.patch(`${API}/tasks/${task.id}`, {
      headers: { Authorization: `Bearer ${admin.token}` },
      data: { title: null },
    })
    expect(invalidResponse.status()).toBe(422)
    const invalidBody = (await invalidResponse.json()) as {
      detail: Array<{ loc: Array<string | number>; msg: string; type: string }>
    }
    expect(invalidBody.detail[0]?.loc).toContain('title')
    const validationMessage = invalidBody.detail[0]?.msg ?? ''
    expect(validationMessage).not.toBe('')

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    let patchCalls = 0
    await page.route((url) => url.pathname.endsWith(`/tasks/${task.id}`), async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      patchCalls += 1
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify(invalidBody),
      })
    })

    const changedTitle = `${taskTitle} changed`
    await page.getByRole('button', { name: `Edit ${taskTitle}` }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Title').fill(changedTitle)
    await dialog.getByRole('button', { name: 'Save changes' }).click()

    await expect(dialog.getByText(validationMessage, { exact: true })).toBeVisible({
      timeout: 10000,
    })
    await expect(dialog.getByRole('heading', { name: 'Edit task' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(patchCalls).toBe(1)

    // Cancel must discard the local edit; the list keeps the original title.
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible()
    await expect(page.getByText(changedTitle, { exact: true })).toBeHidden()

    // Reload proves the failed PATCH did not persist anything.
    await page.reload()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })
    await expect(page.getByText(changedTitle, { exact: true })).toBeHidden()

    const taskResponse = await request.get(`${API}/tasks/${task.id}`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    })
    expect(taskResponse.status()).toBe(200)
    const persisted = (await taskResponse.json()) as { title: string }
    expect(persisted.title).toBe(taskTitle)
  })

  test('task status update shows a 500 error, stays unchanged, then succeeds on retry', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-status-500')
    const taskTitle = uniqueName('Status 500 Task')
    const task = await createTaskApi(request, admin.token, project.id, taskTitle)

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    let patchCalls = 0
    await page.route((url) => url.pathname.endsWith(`/tasks/${task.id}`), async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      patchCalls += 1
      if (patchCalls === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'SERVER_ERROR',
              message: 'Failed to update task status',
            },
          }),
        })
        return
      }
      await route.continue()
    })

    const statusSelect = page.getByLabel(`Status for ${taskTitle}`)
    await expect(statusSelect).toHaveValue('todo')
    await statusSelect.selectOption('in_progress')

    const alert = page.getByRole('alert').filter({
      hasText: 'Failed to update task status',
    })
    await expect(alert).toBeVisible({ timeout: 10000 })

    // No optimistic update: the controlled select still reflects server state.
    await expect(statusSelect).toHaveValue('todo')
    await expect(statusSelect).toBeEnabled()
    expect(patchCalls).toBe(1)

    // Retry succeeds and clears the error.
    await statusSelect.selectOption('in_progress')
    await expect(statusSelect).toHaveValue('in_progress', { timeout: 10000 })
    await expect(alert).toBeHidden({ timeout: 10000 })
    expect(patchCalls).toBe(2)

    // Reload confirms the retry persisted.
    await page.reload()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByLabel(`Status for ${taskTitle}`)).toHaveValue('in_progress', {
      timeout: 20000,
    })
  })
})

test.describe('Phase 8: HIGH priority — delete failure & retry', () => {
  test('milestone delete shows error on 500 and succeeds on retry', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-del-retry')
    const msTitle = uniqueName('Retry Delete MS')
    const ms = await createMilestoneApi(request, admin.token, project.id, msTitle, null)

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()
    await expect(page.getByText(msTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    let deleteCalls = 0
    await page.route((url) => url.pathname.endsWith(`/milestones/${ms.id}`), async (route) => {
      if (route.request().method() !== 'DELETE') return route.continue()
      deleteCalls += 1
      if (deleteCalls === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'Failed to delete milestone' } }),
        })
        return
      }
      await route.continue()
    })

    await page.getByRole('button', { name: `Delete ${msTitle}` }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Delete' }).click()

    const alert = dialog.getByRole('alert')
    await expect(alert).toBeVisible({ timeout: 10000 })
    await expect(alert).toContainText('Failed to delete milestone')
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeEnabled()

    // Retry deletion
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Milestone deleted successfully!')).toBeVisible({ timeout: 10000 })
    await expect(dialog).toBeHidden({ timeout: 10000 })
    await expect(page.getByText(msTitle, { exact: true })).toBeHidden({ timeout: 20000 })
    expect(deleteCalls).toBe(2)
  })

  test('task delete shows error on 500 and succeeds on retry', async ({ page, request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-del-retry')
    const taskTitle = uniqueName('Retry Delete Task')
    const task = await createTaskApi(request, admin.token, project.id, taskTitle)

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByText(taskTitle, { exact: true })).toBeVisible({ timeout: 20000 })

    let deleteCalls = 0
    await page.route((url) => url.pathname.endsWith(`/tasks/${task.id}`), async (route) => {
      if (route.request().method() !== 'DELETE') return route.continue()
      deleteCalls += 1
      if (deleteCalls === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'Failed to delete task' } }),
        })
        return
      }
      await route.continue()
    })

    await page.getByRole('button', { name: `Delete ${taskTitle}` }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Delete' }).click()

    const alert = dialog.getByRole('alert')
    await expect(alert).toBeVisible({ timeout: 10000 })
    await expect(alert).toContainText('Failed to delete task')
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeEnabled()

    // Retry deletion
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Task deleted successfully!')).toBeVisible({ timeout: 10000 })
    await expect(dialog).toBeHidden({ timeout: 10000 })
    await expect(page.getByText(taskTitle, { exact: true })).toBeHidden({ timeout: 20000 })
    expect(deleteCalls).toBe(2)
  })
})

test.describe('Phase 8: HIGH priority — pagination after deleting last item', () => {
  test('milestone pagination returns to page 1 after deleting the only item on page 2', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-ms-pag-del')
    // PAGE_SIZE is 20 -> seed 21 milestones so page 2 has exactly 1 item
    await Promise.all(
      Array.from({ length: 21 }, (_, idx) =>
        createMilestoneApi(
          request,
          admin.token,
          project.id,
          `Paginated MS ${String(idx + 1).padStart(2, '0')}`,
          null,
        ),
      ),
    )

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Milestones' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: 'Next' }).click()
    const region = page.getByRole('region', { name: 'Project milestones' })
    const rowsPage2 = region.locator('tbody tr')
    await expect(rowsPage2).toHaveCount(1, { timeout: 20000 })
    const lastMsTitle = (await rowsPage2.first().locator('th').textContent())?.trim() ?? ''
    expect(lastMsTitle).toMatch(/^Paginated MS /)

    const deleteResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname.startsWith('/api/v1/milestones/'),
    )
    await rowsPage2.first().getByRole('button', { name: `Delete ${lastMsTitle}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    const deleteResponse = await deleteResponsePromise
    expect(deleteResponse.status()).toBe(204)
    await expect(page.getByText('Milestone deleted successfully!')).toBeVisible({ timeout: 10000 })

    // Should automatically return to page 1 with 20 items visible
    await expect(region.locator('tbody tr')).toHaveCount(20, { timeout: 20000 })
    await expect(page.getByText(lastMsTitle, { exact: true })).toBeHidden()
  })

  test('task pagination returns to page 1 after deleting the only item on page 2', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-pag-del')
    // PAGE_SIZE is 20 -> seed 21 tasks so page 2 has exactly 1 item
    await Promise.all(
      Array.from({ length: 21 }, (_, idx) =>
        createTaskApi(
          request,
          admin.token,
          project.id,
          `Paginated Task ${String(idx + 1).padStart(2, '0')}`,
        ),
      ),
    )

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeVisible({ timeout: 20000 })

    await page.getByRole('button', { name: 'Next' }).click()
    const region = page.getByRole('region', { name: 'Project tasks' })
    const rowsPage2 = region.locator('tbody tr')
    await expect(rowsPage2).toHaveCount(1, { timeout: 20000 })
    const deleteBtn = rowsPage2.first().getByRole('button', { name: /^Delete / })
    const lastTaskAria = (await deleteBtn.getAttribute('aria-label')) ?? ''
    const lastTaskTitle = lastTaskAria.replace(/^Delete /, '')
    expect(lastTaskTitle).toMatch(/^Paginated Task /)

    const deleteResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname.startsWith('/api/v1/tasks/'),
    )
    await deleteBtn.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    const deleteResponse = await deleteResponsePromise
    expect(deleteResponse.status()).toBe(204)
    await expect(page.getByText('Task deleted successfully!')).toBeVisible({ timeout: 10000 })

    // Should automatically return to page 1 with 20 items visible
    await expect(region.locator('tbody tr')).toHaveCount(20, { timeout: 20000 })
    await expect(page.getByText(lastTaskTitle, { exact: true })).toBeHidden()
  })
})

test.describe('Phase 8: task pagination navigation', () => {
  test('task list paginates forward and backward with correct ranges and boundaries', async ({
    page,
    request,
  }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-task-pagination')
    // PAGE_SIZE is 20 -> seed 21 tasks so page 2 has exactly 1 item.
    await Promise.all(
      Array.from({ length: 21 }, (_, idx) =>
        createTaskApi(
          request,
          admin.token,
          project.id,
          `Paginated Task ${String(idx + 1).padStart(2, '0')}`,
        ),
      ),
    )

    await loginViaUI(page, admin.email, admin.password)
    await gotoProject(page, project.id)
    await page.getByRole('tab', { name: 'Tasks' }).click()

    const region = page.getByRole('region', { name: 'Project tasks' })
    const rows = region.locator('tbody tr')
    const previous = page.getByRole('button', { name: 'Previous' })
    const next = page.getByRole('button', { name: 'Next' })

    // Page 1: 20 rows, range 1–20, Previous disabled, Next enabled.
    await expect(rows).toHaveCount(20, { timeout: 20000 })
    await expect(page.getByText('Showing 1–20 of 21', { exact: true })).toBeVisible()
    await expect(previous).toBeDisabled()
    await expect(next).toBeEnabled()

    const page1Titles = await region
      .locator('tbody tr th > div > span:first-child')
      .allTextContents()
    expect(page1Titles).toHaveLength(20)

    // Page 2: the remaining row, range 21–21, Previous enabled, Next disabled.
    await next.click()
    await expect(rows).toHaveCount(1, { timeout: 20000 })
    await expect(page.getByText('Showing 21–21 of 21', { exact: true })).toBeVisible()
    await expect(previous).toBeEnabled()
    await expect(next).toBeDisabled()

    const page2Title = (
      await rows.locator('th > div > span:first-child').textContent()
    )?.trim()
    expect(page2Title).toMatch(/^Paginated Task /)
    expect(page1Titles).not.toContain(page2Title)

    // Back to page 1: the page-2 item disappears and boundaries reset.
    await previous.click()
    await expect(rows).toHaveCount(20, { timeout: 20000 })
    await expect(page.getByText('Showing 1–20 of 21', { exact: true })).toBeVisible()
    await expect(page.getByText(page2Title ?? '', { exact: true })).toBeHidden()
    await expect(previous).toBeDisabled()
    await expect(next).toBeEnabled()
  })
})

test.describe('Phase 8: HIGH priority — direct API RBAC enforcement', () => {
  test('team member receives 403 for forbidden task API mutations', async ({ request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-rbac-task-api')
    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8rbactask'),
      name: 'Phase8 RBAC Task Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    const ownTask = await createTaskApi(request, admin.token, project.id, 'RBAC Own Task', member.id)
    const otherTask = await createTaskApi(request, admin.token, project.id, 'RBAC Other Task', null)

    // 1. POST create task -> 403
    const createRes = await request.post(`${API}/projects/${project.id}/tasks`, {
      headers: { Authorization: `Bearer ${member.token}` },
      data: { title: 'Unauthorized Task', status: 'todo', priority: 'medium' },
    })
    expect(createRes.status()).toBe(403)

    // 2. PATCH another user's task -> 403
    const patchOtherRes = await request.patch(`${API}/tasks/${otherTask.id}`, {
      headers: { Authorization: `Bearer ${member.token}` },
      data: { status: 'in_progress' },
    })
    expect(patchOtherRes.status()).toBe(403)

    // 3. PATCH own task manager-only fields (title/priority) -> 403
    const patchOwnPriorityRes = await request.patch(`${API}/tasks/${ownTask.id}`, {
      headers: { Authorization: `Bearer ${member.token}` },
      data: { priority: 'high' },
    })
    expect(patchOwnPriorityRes.status()).toBe(403)

    // 4. DELETE another user's task -> 403
    const deleteOtherRes = await request.delete(`${API}/tasks/${otherTask.id}`, {
      headers: { Authorization: `Bearer ${member.token}` },
    })
    expect(deleteOtherRes.status()).toBe(403)
  })

  test('team member receives 403 for forbidden milestone API mutations', async ({ request }) => {
    const { admin, project } = await registerAdminAndProject(request, 'p8-rbac-ms-api')
    const member = await createUser(request, admin.token, {
      email: uniqueEmail('p8rbacms'),
      name: 'Phase8 RBAC MS Member',
      roles: ['team_member'],
    })
    await addProjectMemberApi(request, admin.token, project.id, member.id, 'member')

    const ms = await createMilestoneApi(request, admin.token, project.id, 'RBAC Milestone', null)

    // 1. POST create milestone -> 403
    const createRes = await request.post(`${API}/projects/${project.id}/milestones`, {
      headers: { Authorization: `Bearer ${member.token}` },
      data: { title: 'Unauthorized MS', status: 'pending' },
    })
    expect(createRes.status()).toBe(403)

    // 2. PATCH milestone status -> 403
    const patchRes = await request.patch(`${API}/milestones/${ms.id}`, {
      headers: { Authorization: `Bearer ${member.token}` },
      data: { status: 'achieved' },
    })
    expect(patchRes.status()).toBe(403)

    // 3. DELETE milestone -> 403
    const deleteRes = await request.delete(`${API}/milestones/${ms.id}`, {
      headers: { Authorization: `Bearer ${member.token}` },
    })
    expect(deleteRes.status()).toBe(403)
  })
})