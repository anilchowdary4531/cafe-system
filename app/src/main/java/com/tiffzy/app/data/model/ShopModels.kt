package com.tiffzy.app.data.model

data class ShopCategoryDto(
    val id: Int,
    val name: String,
    val slug: String,
    val description: String? = null
)

data class ShopAddressDto(
    val addressLine1: String,
    val addressLine2: String? = null,
    val city: String,
    val state: String,
    val pincode: String,
    val latitude: Double,
    val longitude: Double
)

data class PublicShopDto(
    val id: Int,
    val shopName: String,
    val slug: String,
    val description: String? = null,
    val category: ShopCategoryDto? = null,
    val address: ShopAddressDto? = null,
    val distanceKm: Double? = null,
    val isAvailable: Boolean = true,
    val activeProductCount: Int? = null
)

data class PublicShopProductImageDto(
    val id: Int,
    val isPrimary: Boolean = false,
    val sortOrder: Int = 0,
    val url: String
)

data class PublicShopProductDto(
    val id: Int,
    val shopId: Int,
    val productName: String,
    val slug: String,
    val description: String? = null,
    val brand: String? = null,
    val unit: String = "PIECE",
    val sellingPrice: Double,
    val mrp: Double? = null,
    val category: ShopCategoryDto? = null,
    val isAvailable: Boolean = false,
    val isPurchasable: Boolean = false,
    val availableQuantity: Double = 0.0,
    val stockStatus: String = "OUT_OF_STOCK",
    val images: List<PublicShopProductImageDto> = emptyList()
)

data class ShopCategoriesResponse(
    val categories: List<ShopCategoryDto> = emptyList()
)

data class NearbyShopsResponse(
    val shops: List<PublicShopDto> = emptyList()
)

data class ShopProductsResponse(
    val shop: PublicShopDto? = null,
    val products: List<PublicShopProductDto> = emptyList()
)

data class ShopProductDetailResponse(
    val shop: PublicShopDto? = null,
    val product: PublicShopProductDto? = null
)
