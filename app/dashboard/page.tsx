'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'
import { Gift, Copy, Check, Wallet, Users, ClipboardList } from 'lucide-react'

export default function Dashboard(){
  const supabase = createClient()
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<any>(null)
  const [balance, setBalance] = useState(0)
  const [done, setDone] = useState(0)
  const [referrals, setReferrals] = useState(0)
  const [copied, setCopied] = useState(false)
  const [myCode, setMyCode] = useState('')

  useEffect(()=>{
    const load = async () => {
      const { data:{user} } = await supabase.auth.getUser()
      if(!user){ window.location.href='/auth'; return }
      setUser(user)

      let { data: prof } = await supabase.from('profiles').select('*').eq('id', user.id).single()
      // generate my referral code if missing
      if(!prof?.my_referral_code){
        const code = 'REF-' + user.id.slice(0,6).toUpperCase()
        await supabase.from('profiles').upsert({ id: user.id, my_referral_code: code, full_name: user.user_metadata?.full_name })
        prof = { ...prof, my_referral_code: code }
      }
      setProfile(prof)
      setMyCode(prof.my_referral_code)

      const { data: mine } = await supabase.from('user_surveys').select('reward_earned').eq('user_id', user.id)
      setBalance(mine?.reduce((s:number,r:any)=>s+Number(r.reward_earned||0),0)||0)
      setDone(mine?.length||0)

      const { count } = await supabase.from('profiles').select('*', {count:'exact', head:true}).eq('referral_code', prof.my_referral_code)
      setReferrals(count||0)
    }
    load()
  },[])

  const referralLink = typeof window !== 'undefined' ? `${window.location.origin}/auth?ref=${myCode}` : ''

  const copyLink = () => {
    navigator.clipboard.writeText(referralLink)
    setCopied(true); setTimeout(()=>setCopied(false),2000)
  }

  return (
    <div className="max-w-xl mx-auto p-5 bg-[#f8f9fb] min-h-screen">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text- font-bold text-black">Dashboard</h1>
        <Link href="/surveys" className="text-sm bg-black text-white px-4 py-2 rounded-full">Surveys</Link>
      </div>

      {/* Balance Card */}
      <div className="bg-black text-white rounded- p-5 mb-4">
        <p className="text-xs text-gray-400 uppercase tracking-widest">Your Balance</p>
        <p className="text- font-black mt-1">KES {balance}</p>
        <div className="flex gap-6 mt-3 text-xs text-gray-300">
          <span className="flex gap-1 items-center"><ClipboardList className="w-4 h-4"/>{done} done</span>
          <span className="flex gap-1 items-center"><Users className="w-4 h-4"/>{referrals} referrals</span>
        </div>
        <Link href="/withdraw" className="mt-4 inline-flex bg-white text-black px-5 py-2.5 rounded-full text-sm font-bold"><Wallet className="w-4 h-4 mr-2"/>Withdraw to M-Pesa</Link>
      </div>

      {/* Referral Card */}
      <div className="bg-white rounded- border p-5 mb-4">
        <div className="flex items-center gap-2 mb-2"><Gift className="w-5 h-5 text-green-600"/><p className="font-bold text-black text-sm">Refer & Earn KES 10 per friend</p></div>
        <p className="text- text-gray-500 mb-3">Share your link, they get KES 50 bonus, you get KES 10 when they do first survey.</p>
        <div className="flex gap-2">
          <div className="flex-1 bg-gray-50 border rounded-xl px-3 py-3 text-xs text-black truncate">{referralLink}</div>
          <button onClick={copyLink} className="bg-black text-white px-4 rounded-xl text-xs font-bold flex items-center gap-1">{copied ? <Check className="w-4 h-4"/> : <Copy className="w-4 h-4"/>}{copied?'Copied':'Copy'}</button>
        </div>
        <p className="text- text-gray-400 mt-2">Your code: <b className="text-black">{myCode}</b> • {referrals} friends joined</p>
      </div>

      {/* Quick Links */}
      <div className="grid grid-cols-2 gap-3">
        <Link href="/surveys" className="bg-white border rounded-2xl p-4 text-center"><p className="font-bold text-black text-sm">Browse Surveys</p><p className="text- text-gray-500 mt-1">Earn KES 20-50 each</p></Link>
        <Link href="/withdraw" className="bg-white border rounded-2xl p-4 text-center"><p className="font-bold text-black text-sm">M-Pesa Payout</p><p className="text- text-gray-500 mt-1">Min KES 100</p></Link>
      </div>
    </div>
  )
}