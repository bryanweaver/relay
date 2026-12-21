// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App } from '../src/App'

afterEach(cleanup)

describe('Relay rendered ground state', () => {
  it('R1 keeps current replay on cancel and exposes quota errors to assistive technology', () => {
    if (!HTMLDialogElement.prototype.showModal)
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true
      }
    history.replaceState({}, '', '/runs/042?t=18')
    render(<App hashes={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'New run' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm run' }))
    expect(screen.getByRole('alert').textContent).toContain('4 GB available')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe(
      '18 seconds',
    )
  })
})
