import { decide, VARIANTS } from '@/lib/search'
import { validateRequest } from '@/lib/yahtzee'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (!VARIANTS.includes(body.variant))
      throw new Error('نسخهٔ عامل نامعتبر است.')
    return Response.json(decide(validateRequest(body.state), body.variant))
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'درخواست نامعتبر' },
      { status: 400 },
    )
  }
}
