import { useEffect, useState } from 'react';
import type { Order } from '../../src/contract.js';
import { isFinished } from './labels.js';

const RETRY_MS = 3000;

/**
 * Follows one order over server-sent events. The server closes the stream every few minutes.
 * EventSource then reconnects by itself, except after an HTTP error, which we retry here.
 * Each connection starts with the full current order, so nothing is missed.
 */
export function useOrder(orderId: string | null) {
  const [order, setOrder] = useState<Order | null>(null);
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    setOrder(null);
    if (!orderId) return;
    let source: EventSource;
    let timer: number | undefined;

    function connect() {
      source = new EventSource(`/api/orders/${orderId}/events`);
      source.onopen = () => setConnected(true);
      source.addEventListener('order', (event) => {
        const next = JSON.parse(event.data) as Order;
        setOrder(next);
        if (isFinished(next)) source.close(); // otherwise it would reconnect for ever
      });
      source.onerror = () => {
        setConnected(false);
        if (source.readyState === EventSource.CLOSED) timer = window.setTimeout(connect, RETRY_MS);
      };
    }

    connect();
    return () => {
      source.close();
      window.clearTimeout(timer);
    };
  }, [orderId]);

  return { order, connected };
}
