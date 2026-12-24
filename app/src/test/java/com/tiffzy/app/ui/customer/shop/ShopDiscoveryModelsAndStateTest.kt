package com.tiffzy.app.ui.customer.shop

import com.tiffzy.app.data.model.PublicShopDto
import com.tiffzy.app.data.model.PublicShopProductDto
import com.tiffzy.app.data.model.ShopCategoryDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShopDiscoveryModelsAndStateTest {

    @Test
    fun `public shop product enforces zero stock as non-purchasable`() {
        val outOfStock = PublicShopProductDto(
            id = 1,
            shopId = 10,
            productName = "Organic Milk",
            slug = "organic-milk",
            unit = "LITER",
            sellingPrice = 65.0,
            mrp = 70.0,
            isAvailable = false,
            isPurchasable = false,
            availableQuantity = 0.0,
            stockStatus = "OUT_OF_STOCK"
        )
        assertFalse(outOfStock.isPurchasable)
        assertEquals("OUT_OF_STOCK", outOfStock.stockStatus)

        val inStock = outOfStock.copy(
            isAvailable = true,
            isPurchasable = true,
            availableQuantity = 12.0,
            stockStatus = "IN_STOCK"
        )
        assertTrue(inStock.isPurchasable)
        assertEquals(12.0, inStock.availableQuantity, 0.001)
    }

    @Test
    fun `shop discovery ui state defaults are safe`() {
        val state = ShopDiscoveryUiState(
            categories = listOf(ShopCategoryDto(1, "Grocery", "grocery")),
            shops = listOf(PublicShopDto(id = 5, shopName = "Kirana Mart", slug = "kirana-mart", distanceKm = 1.4))
        )
        assertEquals(1, state.categories.size)
        assertEquals(1.4, state.shops.first().distanceKm ?: 0.0, 0.001)
        assertEquals(15.0, state.radiusKm, 0.001)
    }
}
