'use client'

import {
  createContext,
  ReactNode,
  useContext,
  useSyncExternalStore,
} from 'react'

// Simple cart item structure without database dependencies
export type CartItem = {
  productId: string
  name: string
  price: number
  quantity: number
  image?: string | null
}

const EMPTY_CART: CartItem[] = []

function clearStoredCart() {
  try {
    localStorage.removeItem('cart')
  } catch {
    // Ignore: storage may be unavailable
  }
}

function parseCart(json: string | null): CartItem[] {
  if (!json) return []

  try {
    const parsedCart = JSON.parse(json)
    // Validate cart data before using it
    if (
      Array.isArray(parsedCart) &&
      parsedCart.every(
        item =>
          typeof item === 'object' &&
          typeof item.productId === 'string' &&
          typeof item.name === 'string' &&
          !isNaN(Number(item.price)) &&
          !isNaN(Number(item.quantity))
      )
    ) {
      // Ensure prices are always numbers
      return parsedCart.map(item => ({
        ...item,
        price: Number(item.price),
        quantity: Number(item.quantity),
      }))
    }

    // Invalid cart data - clear it
    console.warn('Invalid cart data found in localStorage, clearing cart')
    clearStoredCart()
    return []
  } catch (error) {
    console.error('Failed to load cart from localStorage:', error)
    clearStoredCart() // Clear potentially corrupted data
    return []
  }
}

// localStorage-backed external store so SSR and first client render agree on
// an empty cart; the persisted cart is picked up after hydration.
let cachedJson: string | null | undefined
let cachedItems: CartItem[] = EMPTY_CART
// In-memory fallback keeps the cart working when localStorage is unavailable
let memoryJson: string | null = null
let storageBroken = false
const listeners = new Set<() => void>()

function readCartJson(): string | null {
  if (storageBroken) return memoryJson
  try {
    return localStorage.getItem('cart')
  } catch (error) {
    console.error('Failed to read cart from localStorage:', error)
    storageBroken = true
    return memoryJson
  }
}

function getCartSnapshot(): CartItem[] {
  const json = readCartJson()
  if (json !== cachedJson) {
    cachedJson = json
    cachedItems = parseCart(json)
  }
  return cachedItems
}

function getServerCartSnapshot(): CartItem[] {
  return EMPTY_CART
}

function subscribeToCart(callback: () => void) {
  listeners.add(callback)
  window.addEventListener('storage', callback)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('storage', callback)
  }
}

function writeCart(items: CartItem[]) {
  // Ensure all prices are valid numbers before saving
  const sanitizedItems = items.map(item => ({
    ...item,
    price: Number(item.price),
    quantity: Number(item.quantity),
  }))
  const json = sanitizedItems.length > 0 ? JSON.stringify(sanitizedItems) : null
  if (storageBroken) {
    memoryJson = json
  } else {
    try {
      if (json !== null) {
        localStorage.setItem('cart', json)
      } else {
        localStorage.removeItem('cart')
      }
    } catch (error) {
      console.error('Failed to save cart to localStorage:', error)
      storageBroken = true
      memoryJson = json
    }
  }
  cachedJson = undefined
  listeners.forEach(listener => listener())
}

type CartContextType = {
  items: CartItem[]
  addToCart: (item: CartItem) => void
  removeFromCart: (productId: string) => void
  updateQuantity: (productId: string, quantity: number) => void
  clearCart: () => void
  itemCount: number
  subtotal: number
}

const CartContext = createContext<CartContextType | null>(null)

export const useCart = () => {
  const context = useContext(CartContext)
  if (!context) {
    throw new Error('useCart must be used within a CartProvider')
  }
  return context
}

export function CartProvider({ children }: { children: ReactNode }) {
  const items = useSyncExternalStore(
    subscribeToCart,
    getCartSnapshot,
    getServerCartSnapshot
  )

  const addToCart = (newItem: CartItem) => {
    // Ensure price is a valid number
    if (isNaN(Number(newItem.price)) || Number(newItem.price) <= 0) {
      console.error('Invalid price for item:', newItem)
      return
    }

    // Ensure quantity is valid
    if (isNaN(Number(newItem.quantity)) || Number(newItem.quantity) <= 0) {
      console.error('Invalid quantity for item:', newItem)
      return
    }

    // Normalize the item
    const normalizedItem = {
      ...newItem,
      price: Number(newItem.price),
      quantity: Number(newItem.quantity),
    }

    const current = getCartSnapshot()
    const existingItemIndex = current.findIndex(
      item => item.productId === normalizedItem.productId
    )

    if (existingItemIndex >= 0) {
      // Update quantity if item exists
      const updatedItems = [...current]
      updatedItems[existingItemIndex] = {
        ...updatedItems[existingItemIndex],
        quantity:
          updatedItems[existingItemIndex].quantity + normalizedItem.quantity,
      }
      writeCart(updatedItems)
    } else {
      // Add new item
      writeCart([...current, normalizedItem])
    }
  }

  const removeFromCart = (productId: string) => {
    writeCart(getCartSnapshot().filter(item => item.productId !== productId))
  }

  const updateQuantity = (productId: string, quantity: number) => {
    // Validate quantity
    if (isNaN(quantity) || quantity <= 0) {
      removeFromCart(productId)
      return
    }

    writeCart(
      getCartSnapshot().map(item =>
        item.productId === productId ? { ...item, quantity } : item
      )
    )
  }

  const clearCart = () => {
    writeCart([])
  }

  // Calculate derived values with validation to prevent NaN
  const itemCount = items.reduce((total, item) => {
    const qty = Number(item.quantity)
    return total + (isNaN(qty) ? 0 : qty)
  }, 0)

  const subtotal = items.reduce((total, item) => {
    const price = Number(item.price)
    const qty = Number(item.quantity)
    if (isNaN(price) || isNaN(qty)) return total
    return total + price * qty
  }, 0)

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        itemCount,
        subtotal,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}
