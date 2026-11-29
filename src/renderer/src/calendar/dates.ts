import type { CalendarEvent } from '@shared/calendar'
import { CALENDAR_STATUS_LABELS } from '@shared/calendar'
import { localDay } from '@shared/day'

const MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC'
]
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

function parse(day: string): Date {
  return new Date(`${day}T12:00:00Z`)
}

export function weekdayShort(day: string): string {
  return WEEKDAYS[parse(day).getUTCDay()]
}

export function dayMonth(day: string): string {
  const date = parse(day)
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}

export function dayLabel(day: string): string {
  return `${weekdayShort(day)} ${dayMonth(day)}`
}

export function monthTitle(day: string): string {
  const date = parse(day)
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`.toUpperCase()
}

export function isToday(day: string): boolean {
  return day === localDay()
}

export function statusText(event: CalendarEvent): string {
  if (event.status === 'available') return 'In library'
  if (event.status === 'missing') return 'Missing'
  if (event.status === 'upcoming') return event.day === localDay() ? 'Today' : 'Coming up'
  return 'Not in library'
}

export function eventLabel(event: CalendarEvent): string {
  return [
    event.title,
    event.subtitle,
    CALENDAR_STATUS_LABELS[event.status],
    event.service?.name,
    weekdayShort(event.day),
    dayMonth(event.day)
  ]
    .filter(Boolean)
    .join(', ')
}
