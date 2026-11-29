import { render, screen } from '@testing-library/react'
import { CatalogueCard } from '@/components/CatalogueCard'
import { SeatMeter } from '@/components/SeatMeter'
import { StatTile } from '@/components/StatTile'
import { formatPercent } from '@/lib/format'
import { courses } from '../fixtures'
import { renderWithProviders } from '../render'

describe('SeatMeter', () => {
  it('shows seats left and exposes an accessible meter', () => {
    render(<SeatMeter enrolled={33} capacity={60} />)
    expect(screen.getByText('27 of 60 seats left')).toBeInTheDocument()
    const meter = screen.getByRole('meter')
    expect(meter).toHaveAttribute('aria-valuenow', '33')
    expect(meter).toHaveAttribute('aria-valuemax', '60')
  })

  it('warns when few seats remain', () => {
    render(<SeatMeter enrolled={40} capacity={45} />)
    expect(screen.getByText('5 of 45 seats left')).toHaveClass('text-brass-text')
  })

  it('says when a course is full', () => {
    render(<SeatMeter enrolled={25} capacity={25} />)
    expect(screen.getByText('Course full')).toHaveClass('text-brick')
  })

  it('compact variant shows enrolled over capacity', () => {
    render(<SeatMeter enrolled={12} capacity={40} variant="compact" />)
    expect(screen.getByText('12/40')).toBeInTheDocument()
  })
})

describe('CatalogueCard', () => {
  it('links to the course and shows the catalogue details', () => {
    renderWithProviders(<CatalogueCard course={courses[0]} />)
    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', '/courses/1')
    expect(link).toHaveTextContent('CND-401')
    expect(link).toHaveTextContent('Cloud Native Application Development')
    expect(link).toHaveTextContent('Dr. Anita Kulkarni')
    expect(link).toHaveTextContent('12 weeks')
  })
})

describe('StatTile', () => {
  it('shows the formatted value (reduced motion skips the count-up)', () => {
    render(<StatTile label="Average seat fill" value={0.506} format={formatPercent} footnote="Across all courses" />)
    expect(screen.getByText('Average seat fill')).toBeInTheDocument()
    expect(screen.getByLabelText('51%')).toHaveTextContent('51%')
    expect(screen.getByText('Across all courses')).toBeInTheDocument()
  })

  it('formats large numbers', () => {
    render(<StatTile label="Enrollments" value={12500} />)
    expect(screen.getByLabelText('12,500')).toBeInTheDocument()
  })
})
