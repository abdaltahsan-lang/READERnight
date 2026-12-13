"use client";
import { useEffect, useRef } from "react";

export default function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); close(); }}>
      <div className="between">
        <h2>{title}</h2>
        <button onClick={close}>Close</button>
      </div>
      {children}
    </dialog>
  );
}