'use client'
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase';

type ParsedQ = { text: string; type: 'radio' | 'text'; options: string }

export default function AdminUploader() {
  const supabase = createClient()
  const [raw, setRaw] = useState('')
  const [parsed, setParsed] = useState<{title:string, reward:number, time:number, questions:ParsedQ[]}|null>(null)
  const [surveys, setSurveys] = useState<any[]>([])

  const load = async () => {
    const { data } = await supabase.from('surveys').select('*').order('created_at', {ascending:false})
    setSurveys(data||[])
  }
  useEffect(()=>{load()},[])

  const parseBlock = () => {
    const lines = raw.split('\n').map(l=>l.trim()).filter(Boolean)
    let title = ''
    let reward = 20
    let time = 3
    let questions: ParsedQ[] = []

    lines.forEach(line=>{
      if(/^title:/i.test(line)){ title = line.replace(/^title:/i,'').trim() }
      else if(/^reward:/i.test(line)){ reward = parseInt(line.match(/\d+/)?.[0]||'20') }
      else if(/^time:/i.test(line)){ time = parseInt(line.match(/\d+/)?.[0]||'3') }
      else if(/^(q\d*[:.]|\d+[\.\)]|-)/i.test(line)){
        let q = line.replace(/^(q\d*[:.]|\d+[\.\)]|-)\s*/i,'').trim()
        // Format: Question | option1, option2
        if(q.includes('|')){
          const [qt, opts] = q.split('|')
          questions.push({text:qt.trim(), type:'radio', options:opts.trim()})
        } else if(q.includes('?') && q.includes(',')){
          // Question with comma options but no |
          const parts = q.split('?')
          questions.push({text:parts[0]+'?', type:'radio', options:parts[1].replace(/^[-:]/,'').trim()})
        } else {
          questions.push({text:q, type:q.includes('?') && !q.includes(',') ? 'text' : 'radio', options:q.includes(',')?'':''})
        }
      }
    })

    if(!title && lines[0]) title = lines[0].replace(/^title:/i,'').trim()
    // If no Q lines, treat every line with ? as question
    if(questions.length===0){
      lines.forEach(l=>{
        if(l.includes('?')){
          questions.push({text:l, type:l.includes(',')?'radio':'text', options:''})
        }
      })
    }

    setParsed({title, reward, time, questions})
  }

  const publish = async () => {
    if(!parsed) return
    const formatted = parsed.questions.map(q=>({
      text: q.text,
      type: q.type,
      options: q.options ? q.options.split(',').map(s=>s.trim()) : []
    }))
    const { error } = await supabase.from('surveys').insert({
      title: parsed.title,
      reward_kes: parsed.reward,
      time_minutes: parsed.time,
      questions: formatted,
      status: 'active'
    })
    if(!error){ setRaw(''); setParsed(null); load() }
    else alert(error.message)
  }

  return (
    <div className="max-w-3xl mx-auto p-6 bg-gray-50 min-h-screen">
      <h1 className="text-2xl font-bold text-black mb-2">Paid Surveys Kenya - Smart Uploader</h1>
      <p className="text-sm text-gray-600 mb-4">Paste any block, I extract title, reward, time, questions.</p>

      <div className="bg-white p-4 rounded-xl shadow border border-gray-200 mb-6">
        <textarea
          className="w-full h-48 border border-gray-300 p-3 rounded-lg bg-white text-black placeholder:text-gray-400 text-sm"
          placeholder={`Example:\nTitle: Favorite Soda in Kenya\nReward: 20\nTime: 2\nQ1: What soda do you drink? | Coke, Fanta, Sprite, Stoney\nQ2: How often? | Daily, Weekly, Rarely\nQ3: Any comment?`}
          value={raw}
          onChange={e=>setRaw(e.target.value)}
        />
        <button onClick={parseBlock} className="mt-3 w-full bg-black text-white py-2 rounded-lg">Parse Block</button>
      </div>

      {parsed && (
        <div className="bg-white p-4 rounded-xl shadow border border-green-200 mb-6">
          <h2 className="font-bold text-black">Preview: {parsed.title} - KES {parsed.reward} - {parsed.time} min</h2>
          <ul className="mt-3 space-y-2">
            {parsed.questions.map((q,i)=>(
              <li key={i} className="text-sm text-black border p-2 rounded bg-gray-50">
                <b>Q{i+1}:</b> {q.text} <span className="text-gray-500">{q.options && `-> ${q.options}`}</span>
              </li>
            ))}
          </ul>
          <button onClick={publish} className="mt-4 w-full bg-[#1CA347] text-white py-3 rounded-lg font-bold">Publish to Supabase</button>
        </div>
      )}

      <h3 className="font-bold text-black mb-2">Live ({surveys.length})</h3>
      {surveys.map(s=>(
        <div key={s.id} className="bg-white border p-3 rounded mb-2 text-sm text-black flex justify-between">
          <span>{s.title}</span><span>KES {s.reward_kes}</span>
        </div>
      ))}
    </div>
  )
}