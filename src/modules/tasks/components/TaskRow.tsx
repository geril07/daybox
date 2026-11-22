import {
  Check,
  Target,
  Trash2,
  Calendar,
  GripVertical,
  MoreHorizontal,
  Repeat,
} from 'lucide-react'
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'

import { GroupSelect, useGroupStore } from '@/modules/groups'
import { useTimerStore } from '@/modules/timer'
import {
  formatDate,
  getPlannerDate,
  getTomorrow,
  isOverdue,
} from '@/shared/dates'
import { useUnsavedChanges } from '@/shared/hooks/useUnsavedChanges'
import {
  Button,
  LinkifiedText,
  NumberInput,
  Popover,
  PopoverTrigger,
  PopoverContent,
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/shared/ui'
import { cn } from '@/shared/utils/cn'

import { useTaskStore } from '../store'
import type { Task } from '../types'
import { TaskActionSheet } from './TaskActionSheet'

interface TaskRowProps {
  task: Task
  dragHandleRef?: (element: Element | null) => void
  isDragSource?: boolean
  dayStartMinutes?: number
}

interface TitleSelection {
  start: number
  end: number
  direction: 'forward' | 'backward'
}

function getTitleSelection(container: HTMLElement): TitleSelection | null {
  const selection = container.ownerDocument.getSelection()
  if (
    !selection ||
    selection.isCollapsed ||
    !selection.anchorNode ||
    !selection.focusNode ||
    !container.contains(selection.anchorNode) ||
    !container.contains(selection.focusNode)
  )
    return null

  const offsetOf = (node: Node, offset: number) => {
    const range = container.ownerDocument.createRange()
    range.selectNodeContents(container)
    range.setEnd(node, offset)
    return range.toString().length
  }
  const anchor = offsetOf(selection.anchorNode, selection.anchorOffset)
  const focus = offsetOf(selection.focusNode, selection.focusOffset)
  return {
    start: Math.min(anchor, focus),
    end: Math.max(anchor, focus),
    direction: anchor > focus ? 'backward' : 'forward',
  }
}

function getCaretOffsetAtPoint(
  container: HTMLElement,
  clientX: number,
  clientY: number,
): number | null {
  const documentWithCaretApi = container.ownerDocument as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }

  let node: Node | null = null
  let offset = 0
  const caretPosition = documentWithCaretApi.caretPositionFromPoint?.(
    clientX,
    clientY,
  )
  if (caretPosition) {
    node = caretPosition.offsetNode
    offset = caretPosition.offset
  } else {
    const caretRange = documentWithCaretApi.caretRangeFromPoint?.(
      clientX,
      clientY,
    )
    if (caretRange) {
      node = caretRange.startContainer
      offset = caretRange.startOffset
    }
  }

  if (!node || !container.contains(node)) return null

  const range = container.ownerDocument.createRange()
  range.selectNodeContents(container)
  try {
    range.setEnd(node, offset)
  } catch {
    return null
  }
  return range.toString().length
}

export function TaskRow({
  task,
  dragHandleRef,
  isDragSource,
  dayStartMinutes = 0,
}: TaskRowProps) {
  const [editing, setEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(task.title)
  useUnsavedChanges(editing && editTitle.trim() !== task.title)
  const [actionSheetOpen, setActionSheetOpen] = useState(false)
  const [deleteChoiceOpen, setDeleteChoiceOpen] = useState(false)
  const editRef = useRef<HTMLTextAreaElement>(null)
  const pendingCaretOffsetRef = useRef<number | null>(null)
  const pendingSelectionRef = useRef<TitleSelection | null>(null)
  const selectionGestureRef = useRef<HTMLSpanElement | null>(null)
  const cancelledEditRef = useRef(false)
  const toggleTask = useTaskStore((s) => s.toggleTask)
  const updateTask = useTaskStore((s) => s.updateTask)
  const deleteTask = useTaskStore((s) => s.deleteTask)
  const handleDelete = () => {
    if (task.seriesId) setDeleteChoiceOpen(true)
    else deleteTask(task.id)
  }
  const groups = useGroupStore((s) => s.groups)
  const focusedTaskId = useTimerStore((s) => s.focusedTaskId)
  const focusTask = useTimerStore((s) => s.focusTask)

  const group = groups.find((g) => g.id === task.groupId)
  const showGroupUi = groups.length > 1
  const isFocused = focusedTaskId === task.id
  const overdue =
    !task.completed &&
    task.seriesId === null &&
    task.date !== null &&
    isOverdue(task.date, new Date(), dayStartMinutes)

  useLayoutEffect(() => {
    if (editing && editRef.current) {
      const input = editRef.current
      input.focus()
      const caretOffset = pendingCaretOffsetRef.current ?? input.value.length
      const safeCaretOffset = Math.min(caretOffset, input.value.length)
      const selection = pendingSelectionRef.current
      input.setSelectionRange(
        selection?.start ?? safeCaretOffset,
        selection?.end ?? safeCaretOffset,
        selection?.direction,
      )
      pendingCaretOffsetRef.current = null
      pendingSelectionRef.current = null
    }
  }, [editing])

  useEffect(() => {
    const handleMouseUp = (event: globalThis.MouseEvent) => {
      const container = selectionGestureRef.current
      selectionGestureRef.current = null
      if (event.button !== 0 || !container?.isConnected) return
      const selection = getTitleSelection(container)
      if (!selection) return
      pendingSelectionRef.current = selection
      cancelledEditRef.current = false
      setEditTitle(task.title)
      setEditing(true)
    }
    document.addEventListener('mouseup', handleMouseUp)
    return () => document.removeEventListener('mouseup', handleMouseUp)
  }, [task.title])

  useLayoutEffect(() => {
    const input = editRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${input.scrollHeight}px`
  }, [editTitle, editing])

  const handleStartEdit = (e: MouseEvent<HTMLSpanElement>) => {
    const selection = e.currentTarget.ownerDocument.getSelection()
    if (selection && !selection.isCollapsed) {
      const titleSelection = getTitleSelection(e.currentTarget)
      if (!titleSelection) return
      pendingSelectionRef.current = titleSelection
    }
    cancelledEditRef.current = false
    pendingCaretOffsetRef.current = getCaretOffsetAtPoint(
      e.currentTarget,
      e.clientX,
      e.clientY,
    )
    setEditTitle(task.title)
    setEditing(true)
  }

  const handleSaveEdit = () => {
    if (cancelledEditRef.current) return
    const trimmed = editTitle.trim()
    if (!trimmed || trimmed.length > 280) return
    if (trimmed !== task.title) {
      updateTask(task.id, { title: trimmed })
    }
    setEditing(false)
  }

  const handleCancelEdit = () => {
    cancelledEditRef.current = true
    setEditTitle(task.title)
    setEditing(false)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSaveEdit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleCancelEdit()
    }
  }

  return (
    <div className="@container">
      <div
        className={cn(
          'border-border group grid min-h-[46px] grid-cols-[auto_auto_minmax(0,1fr)_auto] grid-rows-[auto_auto] items-center gap-x-2.5 gap-y-1 border-b border-l-[3px] border-l-transparent px-1.5 py-2 transition-[background-color,transform,box-shadow] duration-200 ease-out @min-[36rem]:flex @min-[36rem]:items-center @min-[36rem]:gap-2.5',
          overdue && 'bg-overdue-bg rounded',
          isFocused && 'border-l-accent',
          isDragSource && 'relative z-10 -translate-y-1 scale-[1.02] shadow-lg',
        )}
      >
        <div
          ref={dragHandleRef}
          className={cn(
            'text-muted-foreground col-start-1 row-start-1 flex w-4 shrink-0 justify-center p-0.5',
            // eslint-disable-next-line react-hooks/refs -- checking presence of callback ref, not reading .current
            dragHandleRef &&
              'cursor-grab opacity-0 transition-opacity duration-120 group-hover:opacity-100 active:cursor-grabbing pointer-coarse:opacity-100',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {dragHandleRef && <GripVertical size={12} />}
        </div>

        <Button
          variant="ghost"
          size="none"
          className={cn(
            'col-start-2 row-start-1 h-[19px] w-[19px] shrink-0 rounded-full border p-0 duration-140',
            task.completed
              ? 'border-success bg-success text-white'
              : 'border-border-strong bg-transparent text-transparent',
          )}
          onClick={() => toggleTask(task.id)}
        >
          {task.completed && <Check size={10} strokeWidth={3} />}
        </Button>

        <div className="col-start-3 row-start-1 min-w-0 flex-1">
          {editing ? (
            <textarea
              ref={editRef}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={handleSaveEdit}
              onKeyDown={handleKeyDown}
              rows={1}
              aria-label="Edit task title (Shift+Enter for new line)"
              title="Shift+Enter for a new line"
              className="focus-indicator text-foreground m-0 block min-h-[19px] w-full resize-none overflow-hidden border-none bg-transparent p-0 text-sm leading-[19px] font-[450]"
              style={{ caretColor: 'var(--accent)' }}
            />
          ) : (
            <span
              className={cn(
                'block cursor-text text-sm leading-[19px] font-[450] break-words whitespace-pre-wrap',
                task.completed ? 'text-fg-3 line-through' : 'text-fg',
              )}
              onClick={handleStartEdit}
              onMouseDown={(e) => {
                if (e.button === 0)
                  selectionGestureRef.current = e.currentTarget
              }}
            >
              <LinkifiedText text={task.title} />
            </span>
          )}
        </div>

        <div className="col-start-1 col-end-5 row-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 @min-[36rem]:contents">
          {showGroupUi && group && (
            <GroupSelect
              groupId={task.groupId}
              groups={groups}
              onChange={(newGroupId) =>
                updateTask(task.id, { groupId: newGroupId })
              }
              triggerProps={{ className: 'flex shrink-0 items-center gap-1.5' }}
            >
              <span
                className="h-[7px] w-[7px] shrink-0 rounded-full"
                style={{ background: group.color }}
              />
              <span
                className="text-muted-foreground max-w-[8rem] truncate text-xs"
                title={group.name}
              >
                {group.name}
              </span>
            </GroupSelect>
          )}

          {task.seriesId && (
            <Repeat
              size={14}
              className="text-muted-foreground shrink-0"
              aria-label="Recurring task"
            />
          )}
          <PomoArea task={task} />
          <DatePickerButton task={task} dayStartMinutes={dayStartMinutes} />
        </div>

        <>
          <div className="group/actions col-start-4 row-start-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-120 group-hover:opacity-100 @max-[36rem]:hidden pointer-coarse:hidden">
            <Button
              variant="ghostDestructive"
              size="icon-sm"
              onClick={() => focusTask(task.id)}
              title="Focus"
            >
              <Target />
            </Button>
            <Button
              variant="ghostDestructive"
              size="icon-sm"
              onClick={handleDelete}
              title="Delete"
            >
              <Trash2 />
            </Button>
          </div>
          <div className="col-start-4 row-start-1 flex shrink-0 items-center gap-0.5 @min-[36rem]:pointer-fine:hidden">
            <Button
              variant="ghostDestructive"
              size="icon-sm"
              onClick={() => setActionSheetOpen(true)}
              title="More actions"
            >
              <MoreHorizontal />
            </Button>
            <TaskActionSheet
              task={task}
              open={actionSheetOpen}
              onOpenChange={setActionSheetOpen}
              onDelete={handleDelete}
            />
          </div>
        </>
        <AlertDialog open={deleteChoiceOpen} onOpenChange={setDeleteChoiceOpen}>
          <AlertDialogContent>
            <AlertDialogTitle>Delete recurring task?</AlertDialogTitle>
            <AlertDialogDescription>
              Skip this occurrence, or delete the series and all its
              occurrences. This cannot be undone.
            </AlertDialogDescription>
            <AlertDialogAction
              onClick={() => useTaskStore.getState().skipOccurrence(task.id)}
            >
              Skip this occurrence
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                if (task.seriesId)
                  useTaskStore.getState().deleteSeries(task.seriesId)
              }}
            >
              Delete whole series
            </AlertDialogAction>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}

function PomoArea({ task }: { task: Task }) {
  const updateTask = useTaskStore((s) => s.updateTask)

  const handleEstimateChange = (n: number | null) => {
    if (n == null) return
    updateTask(task.id, { pomoEstimate: n })
  }

  const handleCompletedChange = (n: number | null) => {
    if (n == null) return
    updateTask(task.id, { pomoCompleted: n })
  }

  const progressPct =
    task.pomoEstimate > 0
      ? Math.min(100, (task.pomoCompleted / task.pomoEstimate) * 100)
      : 0

  return (
    <Popover>
      <PopoverTrigger className="flex h-7 min-w-8 shrink-0 items-center">
        <span className="text-fg-2 relative text-xs leading-none tabular-nums">
          {task.pomoCompleted}/{task.pomoEstimate}
          <span className="absolute top-full left-0 mt-px block h-[1.5px] w-full">
            <span
              className="bg-accent absolute top-0 left-0 block h-full transition-[width] duration-200 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </span>
        </span>
      </PopoverTrigger>
      <PopoverContent className="z-40 w-fit flex-row gap-3 p-3">
        <div className="flex min-w-[100px] flex-col items-center gap-2">
          <label className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
            Estimate
          </label>
          <NumberInput
            value={task.pomoEstimate}
            onValueChange={handleEstimateChange}
            min={0}
            max={99}
          />
        </div>
        <div className="flex min-w-[100px] flex-col items-center gap-2">
          <label className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
            Completed
          </label>
          <NumberInput
            value={task.pomoCompleted}
            onValueChange={handleCompletedChange}
            min={0}
            max={99}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}

function DatePickerButton({
  task,
  dayStartMinutes,
}: {
  task: Task
  dayStartMinutes: number
}) {
  const updateTask = useTaskStore((s) => s.updateTask)

  return (
    <Popover>
      <PopoverTrigger>
        <span
          className="text-muted-foreground flex h-7 w-7 items-center justify-center rounded-md transition-all duration-120"
          title="Schedule"
        >
          <Calendar size={14} />
        </span>
      </PopoverTrigger>
      <PopoverContent className="z-40 min-w-[190px] p-2">
        <div className="mb-2 flex gap-1">
          {[
            {
              label: 'Today',
              value: getPlannerDate(new Date(), dayStartMinutes),
            },
            {
              label: 'Tomorrow',
              value: formatDate(getTomorrow(new Date(), dayStartMinutes)),
            },
            { label: 'Unscheduled', value: null },
          ].map((preset) => (
            <Button
              key={preset.label}
              variant="ghost"
              size="none"
              className="border-border hover:border-accent hover:text-accent hover:bg-accent-bg flex-1 shrink rounded-md px-1 py-1.5 text-center text-xs duration-120"
              onClick={() => updateTask(task.id, { date: preset.value })}
            >
              {preset.label}
            </Button>
          ))}
        </div>
        <input
          type="date"
          className="focus-indicator border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs transition-colors duration-140"
          onChange={(e) =>
            updateTask(task.id, { date: e.target.value || null })
          }
        />
      </PopoverContent>
    </Popover>
  )
}
