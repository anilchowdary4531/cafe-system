package com.tiffzy.app.ui.customer.shop

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tiffzy.app.data.model.PublicShopDto
import com.tiffzy.app.data.model.PublicShopProductDto
import com.tiffzy.app.data.model.ShopCategoryDto
import com.tiffzy.app.data.remote.ApiService
import com.tiffzy.app.data.remote.RetrofitClient
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ShopDiscoveryUiState(
    val categories: List<ShopCategoryDto> = emptyList(),
    val shops: List<PublicShopDto> = emptyList(),
    val selectedCategoryId: Int? = null,
    val searchQuery: String = "",
    val latitude: Double? = null,
    val longitude: Double? = null,
    val radiusKm: Double = 15.0,
    val isLoadingShops: Boolean = false,
    val shopsError: String? = null,

    val currentShop: PublicShopDto? = null,
    val products: List<PublicShopProductDto> = emptyList(),
    val productQuery: String = "",
    val inStockOnly: Boolean = false,
    val isLoadingProducts: Boolean = false,
    val productsError: String? = null,

    val selectedProduct: PublicShopProductDto? = null,
    val isLoadingProductDetail: Boolean = false,
    val productDetailError: String? = null
)

class ShopDiscoveryViewModel(
    private val apiService: ApiService = RetrofitClient.apiService
) : ViewModel() {

    private val _uiState = MutableStateFlow(ShopDiscoveryUiState())
    val uiState: StateFlow<ShopDiscoveryUiState> = _uiState.asStateFlow()

    fun loadCategories() {
        viewModelScope.launch {
            runCatching { apiService.getCustomerShopCategories() }
                .onSuccess { res ->
                    _uiState.update { it.copy(categories = res.categories) }
                }
        }
    }

    fun updateLocation(lat: Double, lng: Double, radiusKm: Double = 15.0) {
        _uiState.update { it.copy(latitude = lat, longitude = lng, radiusKm = radiusKm) }
        loadShops()
    }

    fun selectCategory(categoryId: Int?) {
        _uiState.update { it.copy(selectedCategoryId = categoryId) }
        loadShops()
    }

    fun updateSearchQuery(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
        loadShops()
    }

    fun loadShops() {
        val state = _uiState.value
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingShops = true, shopsError = null) }
            try {
                val q = state.searchQuery.trim().ifEmpty { null }
                val res = if (state.latitude != null && state.longitude != null) {
                    apiService.getNearbyCustomerShops(
                        lat = state.latitude,
                        lng = state.longitude,
                        radiusKm = state.radiusKm,
                        categoryId = state.selectedCategoryId,
                        query = q
                    )
                } else {
                    apiService.searchCustomerShops(
                        query = q,
                        categoryId = state.selectedCategoryId
                    )
                }
                _uiState.update { it.copy(shops = res.shops, isLoadingShops = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoadingShops = false,
                        shopsError = e.message ?: "Failed to load nearby retail shops"
                    )
                }
            }
        }
    }

    fun loadShopProducts(shopId: Int, query: String? = null, inStockOnly: Boolean? = null) {
        val effectiveQuery = query ?: _uiState.value.productQuery
        val effectiveInStock = inStockOnly ?: _uiState.value.inStockOnly
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    productQuery = effectiveQuery,
                    inStockOnly = effectiveInStock,
                    isLoadingProducts = true,
                    productsError = null
                )
            }
            try {
                val res = apiService.getCustomerShopProducts(
                    shopId = shopId,
                    query = effectiveQuery.trim().ifEmpty { null },
                    inStockOnly = if (effectiveInStock) true else null
                )
                _uiState.update {
                    it.copy(
                        currentShop = res.shop,
                        products = res.products,
                        isLoadingProducts = false
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoadingProducts = false,
                        productsError = e.message ?: "Failed to load shop products"
                    )
                }
            }
        }
    }

    fun loadProductDetail(shopId: Int, productId: Int) {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingProductDetail = true, productDetailError = null) }
            try {
                val res = apiService.getCustomerShopProductDetail(shopId = shopId, productId = productId)
                _uiState.update {
                    it.copy(
                        currentShop = res.shop ?: it.currentShop,
                        selectedProduct = res.product,
                        isLoadingProductDetail = false
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoadingProductDetail = false,
                        productDetailError = e.message ?: "Failed to load product details"
                    )
                }
            }
        }
    }
}
