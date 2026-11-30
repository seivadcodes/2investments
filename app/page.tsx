'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'

type Survey = { id:number; title:string; reward_kes:number; time_minutes:number; questions:any[] }

export default function HomePage(){
  const supabase = createClient()
  const [surveys, setSurveys] = useState<Survey[]>([])
  const [user, setUser] = useState<any>(null)

  useEffect(()=>{
    const init = async () => {
      const { data:{user} } = await supabase.auth.getUser()
      setUser(user)
      const { data } = await supabase.from('surveys').select('*').eq('status','active').order('created_at',{ascending:false}).limit(6)
      setSurveys((data as any)||[])
    }
    init()
  },[])

  return (
    <div className="min-h-screen bg-[#f8f9fb]">
      {/* Nav */}
      <nav className="max-w-5xl mx-auto px-5 py-4 flex justify-between items-center">
        <b className="text-black text-">Paid Surveys Kenya</b>
        <Link href={user ? "/dashboard" : "/auth"} className="bg-black text-white px-5 py-2 rounded-full text-sm font-bold">
          {user ? "Dashboard" : "Sign In"}
        </Link>
      </nav>

      {/* Hero */}
      <div className="max-w-5xl mx-auto px-5 pt-10 pb-8 grid md:grid-cols-2 gap-8 items-center">
        <div>
          <h1 className="text- leading-[1.1] font-black text-black tracking-tight">Earn M-Pesa answering 2-min surveys</h1>
          <p className="text- text-gray-600 mt-3 leading-relaxed">Real Kenyan brands pay for your opinion. KES 20-50 per survey. No fees. Instant M-Pesa.</p>
          <div className="flex gap-3 mt-6">
            <Link href="/surveys" className="bg-[#1CA347] text-white px-7 py-3.5 rounded-full font-bold text-sm">Start Earning</Link>
            <div className="bg-white border px-4 py-3 rounded-full text-xs text-black"><b>1,247</b> Kenyans paid today</div>
          </div>
        </div>
        <div className="bg-black text-white rounded- p-6">
          <p className="text-xs uppercase tracking-widest text-gray-400">Today's Payouts</p>
          <p className="text-3xl font-black mt-2">KES 47,320</p>
          <p className="text-sm text-gray-400 mt-1">Paid via M-Pesa in last 24h</p>
        </div>
      </div>

      {/* Available Surveys */}
      <div className="max-w-5xl mx-auto px-5 pb-20">
        <div className="flex justify-between items-center mb-4">
          <h2 className="font-bold text-black text-">Available Now ({surveys.length})</h2>
          <Link href="/surveys" className="text-sm font-semibold text-black underline">View all</Link>
        </div>
        <div className="grid md:grid-cols-2 gap-3">
          {surveys.map(s=>(
            <div key={s.id} className="bg-white p-4 rounded- border flex justify-between items-center shadow-sm">
              <div>
                <p className="font-semibold text-black text-">{s.title}</p>
                <p className="text- text-gray-500 mt-1">{s.time_minutes} min • {s.questions?.length||0} Qs • <span className="text-green-700 font-bold bg-green-50 px-2 py-0.5 rounded-full">KES {s.reward_kes}</span></p>
              </div>
              <Link href="/surveys" className="bg-black text-white px-4 py-2 rounded-full text-xs font-bold">Start</Link>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}