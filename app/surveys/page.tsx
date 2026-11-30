'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase';

type Survey = {
  id: number
  title: string
  description?: string
  reward_kes: number
  time_minutes: number
  completed_count?: number
  questions: { text: string; type: string; options: string[] }[]
}

export default function SurveysPage() {
  const supabase = createClient()
  const [surveys, setSurveys] = useState<Survey[]>([])
  const [doneIds, setDoneIds] = useState<number[]>([])
  const [balance, setBalance] = useState(0)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Survey | null>(null)
  const [answers, setAnswers] = useState<Record<number,string>>({})
  const [qIndex, setQIndex] = useState(0)
  const [submitting, setSubmitting] = useState(false)

  const load = async () => {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if(!user){ setLoading(false); return }

    const { data: all } = await supabase.from('surveys').select('*').eq('status','active').order('created_at',{ascending:false})
    const { data: mine } = await supabase.from('user_surveys').select('survey_id, reward_earned').eq('user_id', user.id)
    
    setSurveys((all as any) || [])
    setDoneIds(mine?.map((m:any)=>m.survey_id) || [])
    setBalance(mine?.reduce((sum:number, r:any)=> sum + Number(r.reward_earned||0), 0) || 0)
    setLoading(false)
  }

  useEffect(()=>{ load() },[])

  const available = surveys.filter(s=>!doneIds.includes(s.id))

  const openSurvey = (s:Survey) => {
    setSelected(s)
    setAnswers({})
    setQIndex(0)
  }

  const submitSurvey = async () => {
    if(!selected) return
    setSubmitting(true)
    const { data: { user } } = await supabase.auth.getUser()
    if(!user) return

    const { error } = await supabase.from('user_surveys').insert({
      user_id: user.id,
      survey_id: selected.id,
      survey_title: selected.title, // for old table compatibility
      status: 'completed',
      reward_earned: selected.reward_kes,
      answers: answers,
      completed_at: new Date().toISOString()
    })

    if(!error){
      await supabase.from('surveys').update({ 
        completed_count: (selected.completed_count || 0) + 1 
      }).eq('id', selected.id)
      setSelected(null)
      load()
    } else {
      alert(error.message)
    }
    setSubmitting(false)
  }

  if(loading){
    return (
      <div className="max-w-xl mx-auto p-6 bg-[#f8f9fb] min-h-screen">
        <div className="h-7 w-52 bg-gray-200 rounded-lg animate-pulse mb-2"></div>
        <div className="h-4 w-32 bg-gray-100 rounded animate-pulse mb-8"></div>
        {[1,2,3].map(i=><div key={i} className="h-24 bg-white border border-gray-100 rounded-2xl animate-pulse mb-3"></div>)}
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto p-5 bg-[#f8f9fb] min-h-screen">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text- font-bold text-black tracking-tight">Paid Surveys Kenya</h1>
          <p className="text- text-gray-500 mt-0.5">{available.length} available • {doneIds.length} completed</p>
        </div>
        <div className="bg-black text-white px-4 py-2 rounded-full text- font-bold">KES {balance}</div>
      </div>

      {available.length===0 ? (
        <div className="bg-white p-8 rounded- text-center border border-gray-100 shadow-sm">
          <p className="text-black font-semibold">All caught up!</p>
          <p className="text-sm text-gray-500 mt-1">You’ve done all {surveys.length} surveys. New ones drop daily.</p>
          <button onClick={load} className="mt-4 text-sm bg-gray-900 text-white px-4 py-2 rounded-full">Refresh</button>
        </div>
      ) : (
        <div className="space-y-3">
          {available.map(s=>(
            <div key={s.id} className="bg-white p-4 rounded- shadow-sm border border-gray-100 flex justify-between items-center">
              <div className="pr-3">
                <p className="font-semibold text- text-black leading-tight">{s.title}</p>
                <p className="text- text-gray-500 mt-1.5">
                  <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full font-bold">KES {s.reward_kes}</span>
                  <span className="ml-2">{s.time_minutes} min • {s.questions?.length||0} Qs</span>
                </p>
              </div>
              <button onClick={()=>openSurvey(s)} className="bg-black text-white px-5 py-2.5 rounded-full text- font-semibold shrink-0">Start</button>
            </div>
          ))}
        </div>
      )}

      {/* REAL SURVEY MODAL */}
      {selected && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full sm:max-w-lg rounded-t- sm:rounded- p-5 max-h- overflow-auto">
            <div className="flex justify-between items-start mb-4">
              <h2 className="font-bold text- text-black leading-tight pr-4">{selected.title}</h2>
              <button onClick={()=>setSelected(null)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500">✕</button>
            </div>
            
            <div className="w-full bg-gray-100 h-1.5 rounded-full mb-4 overflow-hidden">
              <div className="bg-black h-1.5 rounded-full transition-all" style={{width:`${((qIndex+1)/selected.questions.length)*100}%`}}></div>
            </div>

            <p className="text- uppercase tracking-widest text-gray-400 font-semibold mb-2">Question {qIndex+1} of {selected.questions.length}</p>
            <p className="font-medium text- text-black mb-5 leading-snug">{selected.questions[qIndex]?.text}</p>

            <div className="space-y-2.5 mb-7">
              {selected.questions[qIndex]?.type === 'text' || selected.questions[qIndex]?.options?.length===0 ? (
                <textarea
                  className="w-full border border-gray-300 p-3.5 rounded-xl bg-white text-black placeholder:text-gray-400 text- focus:outline-none focus:border-black"
                  placeholder="Type your answer..."
                  rows={3}
                  value={answers[qIndex]||''}
                  onChange={e=>setAnswers({...answers, [qIndex]: e.target.value})}
                />
              ) : (
                selected.questions[qIndex]?.options?.map((opt:string,i:number)=>(
                  <label key={i} className={`flex items-center gap-3 border p-3.5 rounded-xl cursor-pointer transition-all ${answers[qIndex]===opt ? 'border-black bg-gray-900 text-white' : 'border-gray-200 bg-white text-black hover:border-gray-300'}`}>
                    <input type="radio" className="hidden" name={`q${qIndex}`} checked={answers[qIndex]===opt} onChange={()=>setAnswers({...answers, [qIndex]:opt})} />
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${answers[qIndex]===opt ? 'border-white' : 'border-gray-300'}`}>
                      {answers[qIndex]===opt && <div className="w-2.5 h-2.5 bg-white rounded-full"></div>}
                    </div>
                    <span className="text-">{opt}</span>
                  </label>
                ))
              )}
            </div>

            <div className="flex gap-3">
              {qIndex>0 && <button onClick={()=>setQIndex(qIndex-1)} className="flex-1 border border-gray-200 py-3.5 rounded-xl text- font-medium text-black">Back</button>}
              {qIndex < selected.questions.length-1 ? (
                <button disabled={!answers[qIndex]} onClick={()=>setQIndex(qIndex+1)} className="flex-1 bg-black text-white py-3.5 rounded-xl text- font-semibold disabled:opacity-30">Next</button>
              ) : (
                <button disabled={!answers[qIndex] || submitting} onClick={submitSurvey} className="flex-1 bg-[#1CA347] text-white py-3.5 rounded-xl font-bold text- disabled:opacity-30">
                  {submitting ? 'Saving...' : `Submit & Earn KES ${selected.reward_kes}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}