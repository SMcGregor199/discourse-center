import { expect, test } from 'vitest'

test('intentional hosted CI failure for PR #7', () => {
  expect(1 + 1).toBe(3)
})
