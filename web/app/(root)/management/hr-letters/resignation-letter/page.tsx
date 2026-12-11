"use client"

import * as React from "react"
import { addDays, format } from "date-fns"
import { IconLogout2 } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { DateField, FormRow } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { b, BnBlock, bnDate, En, LetterMeta } from "@/components/hr-kit/letter-parts"
import { Letterhead, Signatures } from "@/components/hr-kit/print"

const REASONS = ["পারিবারিক কারণে", "অসুস্থতার কারণে", "উচ্চশিক্ষার জন্য", "অন্যত্র চাকুরীর কারণে", "বাসস্থান পরিবর্তনের কারণে"]

export default function ResignationLetterPage() {
  const [submitDate, setSubmitDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [noticeDays, setNoticeDays] = React.useState("60")
  const [reason, setReason] = React.useState(REASONS[0])
  const [recipient, setRecipient] = React.useState(() => b("ব্যবস্থাপক (মানব সম্পদ ও প্রশাসন)"))

  const lastDay = format(addDays(new Date(`${submitDate}T00:00:00`), Number(noticeDays) || 0), "yyyy-MM-dd")

  return (
    <LetterWorkspace
      icon={IconLogout2}
      title="Resignation Letter"
      description="Resignation under Labour Act §27 with the notice period."
      options={() => (
        <>
          <FormRow label="Submitted on">
            <DateField value={submitDate} onChange={setSubmitDate} />
          </FormRow>
          <FormRow label="Notice period (days)" hint="Permanent worker: 60 days; temporary: 30 / 14 days.">
            <Input type="number" min={0} value={noticeDays} onChange={(e) => setNoticeDays(e.target.value)} className="h-9" />
          </FormRow>
          <FormRow label="Reason">
            <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-full font-sutonny">
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {b(r)}
                </option>
              ))}
            </NativeSelect>
          </FormRow>
          <FormRow label="Addressed to (Bangla)">
            <Input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              onBlur={(e) => setRecipient(b(e.target.value))}
              className="h-9 font-sutonny"
            />
          </FormRow>
        </>
      )}
      render={({ employee: e, company }) => (
        <>
          <Letterhead company={company} title={<span className="font-sutonny">{b("ইস্তফাপত্র")}</span>} />
          <BnBlock className="space-y-4">
            <LetterMeta left={null} right={<>{b("তারিখঃ ")}{bnDate(submitDate)}</>} />
            <p>
              {b("বরাবর,")}<br />
              {b(recipient)}<br />
              <En>{company.name}</En>
            </p>
            <p>{b("বিষয়ঃ চাকুরী হতে ইস্তফা প্রদান প্রসঙ্গে।")}</p>
            <p>{b("জনাব,")}</p>
            <p>
              {b("বিনীত নিবেদন এই যে, আমি ")}
              {e.nameBn}
              {b(", আইডি নং ")}
              <En>{e.employeeId}</En>
              {b(", কার্ড নং ")}
              {e.cardNo}
              {b(", ")}
              {e.designationBn}
              {b(" পদে ")}
              {bnDate(e.joiningDate)}
              {b(" তারিখ হতে অত্র প্রতিষ্ঠানে কর্মরত আছি। ")}
              {b(reason)}
              {b(" আমার পক্ষে চাকুরী চালিয়ে যাওয়া সম্ভব হচ্ছে না।")}
            </p>
            <p>
              {b("অতএব, বাংলাদেশ শ্রম আইন, ২০০৬ এর ধারা ২৭ অনুযায়ী ")}
              {noticeDays}
              {b(" দিনের নোটিশ প্রদান পূর্বক ")}
              {bnDate(lastDay)}
              {b(" তারিখ হতে আমি চাকুরী হতে ইস্তফা দিতে চাই। আমার ইস্তফাপত্র গ্রহণ করে আইনানুগ সকল পাওনাদি পরিশোধের জন্য বিনীত অনুরোধ করছি।")}
            </p>
            <p className="pt-6">
              {b("বিনীত নিবেদক,")}<br /><br /><br />
              {e.nameBn}<br />
              {e.designationBn}, <En>{e.section}</En>
            </p>
            <Signatures labels={[b("শ্রমিকের স্বাক্ষর"), b("বিভাগীয় প্রধানের সুপারিশ"), b("কর্তৃপক্ষের অনুমোদন")]} />
          </BnBlock>
        </>
      )}
    />
  )
}
