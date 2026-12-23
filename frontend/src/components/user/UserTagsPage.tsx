import { useEffect, useState } from 'react'
import { Tag } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDate } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { TagChip } from '@/components/shared/Primitives'
import { Card, CardSub, CardTitle } from '@/components/ui/card'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

export function UserTagsPage() {
  const [rows, setRows] = useState<any[] | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api<any>('/user/tags')
      if (cancelled) return
      if (d && Array.isArray(d.Data)) setRows(d.Data)
      else if (d) setRows([])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const list = rows || []

  return (
    <>
      <PageHeader title="Strategy Tag" crumb="Strategy Tag" sub="Strategy tags allotted to your account" />

      {!rows ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading strategy tags…' : 'Unable to load strategy tags.'}
        </div>
      ) : (
        <>
          <Card className="mb-4 px-[18px] py-4">
            <CardTitle className="justify-between">
              My Tags <CardSub>{list.length} allotted</CardSub>
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              {list.length ? (
                list.map((t: any, i: number) => (
                  <TagChip key={t.id ?? i} className="gap-1.5 px-[13px] py-[6px] text-xs">
                    <Tag className="size-3.5" />
                    {t.name}
                  </TagChip>
                ))
              ) : (
                <span className="text-[11.5px] text-muted">No tags allotted yet</span>
              )}
            </div>
            <div className="my-3.5 h-px bg-line2" />
            <div className="text-[11.5px] text-muted">
              These tags are allotted by your admin. They group charting signals and filter trade history.
            </div>
          </Card>

          <TableWrap>
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>TAG</TH>
                  <TH>CREATED</TH>
                </TR>
              </THead>
              <TBody>
                {list.length ? (
                  list.map((t: any, i: number) => (
                    <TR key={t.id ?? i}>
                      <TD>{i + 1}</TD>
                      <TD>
                        <TagChip>{t.name}</TagChip>
                      </TD>
                      <TD>{shortDate(t.created_at)}</TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={3} className="border-b-0 py-8 text-center text-[12.5px] text-muted">
                      No tags allotted yet
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}
    </>
  )
}
