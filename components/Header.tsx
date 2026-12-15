// components/Header.tsx
'use client'
import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'

export default function Header(){
  const [open,setOpen]=useState(false)
  return (
    <header className="sticky top-0 z-50 w-full bg-white/95 backdrop-blur border-b border-zinc-200">
    
    </header>
  )
}