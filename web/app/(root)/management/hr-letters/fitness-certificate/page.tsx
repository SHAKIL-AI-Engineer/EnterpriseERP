"use client"

import * as React from "react"
import { differenceInYears, format } from "date-fns"
import { IconHeartbeat } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { DateField, FormRow } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { b, BnBlock, bnDate, En, LetterMeta } from "@/components/hr-kit/letter-parts"
import { InfoTable, Letterhead, Signatures } from "@/components/hr-kit/print"

export default function FitnessCertificatePage() {
  const [examDate, setExamDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [height, setHeight] = React.useState("5' 4\"")
  const [weight, setWeight] = React.useState("52")
  const [blood, setBlood] = React.useState("B+")
  const [mark, setMark] = React.useState(() => b("বাম হাতে কাটা দাগ"))
  const [doctor, setDoctor] = React.useState("Dr. Md. Abdul Hannan, MBBS")
  const [fit, setFit] = React.useState(true)

  return (
    <LetterWorkspace
      icon={IconHeartbeat}
      title="Employee Fitness Certificate"
      description="Certificate of fitness signed by the factory doctor (Labour Act §34/§37)."
      options={() => (
        <>
          <FormRow label="Examination date">
            <DateField value={examDate} onChange={setExamDate} />
          </FormRow>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Height">
              <Input value={height} onChange={(e) => setHeight(e.target.value)} className="h-9" />
            </FormRow>
            <FormRow label="Weight (kg)">
              <Input value={weight} onChange={(e) => setWeight(e.target.value)} className="h-9" />
            </FormRow>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Blood group">
              <NativeSelect value={blood} onChange={(e) => setBlood(e.target.value)} className="h-9 w-full">
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </NativeSelect>
            </FormRow>
            <FormRow label="Result">
              <NativeSelect value={fit ? "fit" : "unfit"} onChange={(e) => setFit(e.target.value === "fit")} className="h-9 w-full">
                <option value="fit">Fit</option>
                <option value="unfit">Not fit</option>
              </NativeSelect>
            </FormRow>
          </div>
          <FormRow label="Identification mark (Bangla)">
            <Input
              value={mark}
              onChange={(e) => setMark(e.target.value)}
              onBlur={(e) => setMark(b(e.target.value))}
              className="h-9 font-sutonny"
            />
          </FormRow>
          <FormRow label="Doctor">
            <Input value={doctor} onChange={(e) => setDoctor(e.target.value)} className="h-9" />
          </FormRow>
        </>
      )}
      render={({ employee: e, company }) => {
        const age = differenceInYears(new Date(`${examDate}T00:00:00`), new Date(`${e.dateOfBirth}T00:00:00`))
        return (
          <>
            <Letterhead
              company={company}
              title={<span className="font-sutonny">{b("সক্ষমতা প্রত্যয়নপত্র")}</span>}
              subtitle="Certificate of Fitness"
            />
            <BnBlock className="space-y-4">
              <LetterMeta left={<>{b("ক্রমিক নংঃ ")}{e.cardNo}</>} right={<>{b("তারিখঃ ")}{bnDate(examDate)}</>} />
              <InfoTable
                rows={[
                  [b("নাম"), e.nameBn],
                  [b("আইডি / কার্ড নং"), <><En>{e.employeeId}</En> / {e.cardNo}</>],
                  [b("পিতার নাম"), e.fatherNameBn],
                  [b("মাতার নাম"), e.motherNameBn],
                  [b("লিঙ্গ"), b(e.gender === "Female" ? "মহিলা" : "পুরুষ")],
                  [b("ঠিকানা"), e.addressBn],
                  [b("পদবী"), e.designationBn],
                  [b("জন্ম তারিখ"), bnDate(e.dateOfBirth)],
                  [b("বয়স (চিকিৎসকের মতে)"), <>{age}{b(" বছর")}</>],
                  [b("উচ্চতা"), <En key="height">{height}</En>],
                  [b("ওজন"), <>{weight}{b(" কেজি")}</>],
                  [b("রক্তের গ্রুপ"), <En key="blood">{blood}</En>],
                  [b("সনাক্তকরণ চিহ্ন"), b(mark)],
                ]}
              />
              <p>
                {b("আমি এই মর্মে প্রত্যয়ন করছি যে, উপরোক্ত ব্যক্তিকে আমি ব্যক্তিগতভাবে পরীক্ষা করেছি। তিনি প্রাপ্তবয়স্ক এবং তাঁর বয়স ")}
                {age}
                {b(" বছর। তিনি অত্র প্রতিষ্ঠানে প্রাপ্তবয়স্ক শ্রমিক হিসেবে কাজ করার জন্য শারীরিকভাবে ")}
                <strong>{b(fit ? "সক্ষম" : "অক্ষম")}</strong>
                {b("।")}
              </p>
              <Signatures
                labels={[
                  b("শ্রমিকের স্বাক্ষর / টিপসই"),
                  <span key="d">
                    {b("রেজিস্টার্ড চিকিৎসকের স্বাক্ষর")}
                    <br />
                    <En className="text-[11px]">{doctor}</En>
                  </span>,
                ]}
              />
            </BnBlock>
          </>
        )
      }}
    />
  )
}
